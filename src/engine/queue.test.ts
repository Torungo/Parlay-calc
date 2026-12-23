import { describe, expect, it, vi } from 'vitest';
import { BACKGROUND, type Clock, INTERACTIVE, PROGRESSIVE, RateQueue, realClock, Retry } from './queue';

class FakeClock implements Clock {
  t = 1_000_000; private id = 0; private timers = new Map<number, { at: number; fn: () => void }>();
  now() { return this.t; }
  setTimeout(fn: () => void, ms: number) { this.timers.set(++this.id, { at: this.t + ms, fn }); return this.id; }
  clearTimeout(h: unknown) { this.timers.delete(h as number); }
  async advance(ms: number) {
    const end = this.t + ms;
    for (;;) {
      await flush();
      const next = [...this.timers].sort((a, b) => a[1].at - b[1].at)[0];
      if (!next || next[1].at > end) break;
      this.timers.delete(next[0]); this.t = Math.max(this.t, next[1].at); next[1].fn();
    }
    this.t = end; await flush();
  }
}
const flush = async () => { for (let i = 0; i < 20; i++) await Promise.resolve(); };
const setup = (o: Partial<ConstructorParameters<typeof RateQueue>[0]> = {}) => {
  const clock = new FakeClock(), q = new RateQueue({ limit: 60, windowMs: 60_000, backgroundReserve: 20, concurrency: 6, clock, ...o }), sent: { key: string; at: number }[] = [];
  const add = (key: string, priority: 0 | 1 | 2 = INTERACTIVE, signal?: AbortSignal) => q.add(key, async () => { sent.push({ key, at: clock.now() }); return key; }, { priority, signal });
  return { clock, q, sent, add };
};

describe('rate limit', () => {
  it('never sends more than 55 in any moving minute, and loses nothing', async () => {
    const { clock, sent, add } = setup();
    const all = Array.from({ length: 200 }, (_, i) => add(`k${i}`));
    for (let i = 0; i < 40; i++) await clock.advance(10_000);
    await Promise.all(all);
    expect(sent).toHaveLength(200);
    for (const s of sent) expect(sent.filter((x) => x.at > s.at - 60_000 && x.at <= s.at).length).toBeLessThanOrEqual(55);
  });
  it('spaces MusicBrainz one second apart', async () => {
    const { clock, sent, add } = setup({ limit: 1, windowMs: 1_000, margin: 0, concurrency: 1 });
    for (let i = 0; i < 5; i++) void add(`k${i}`);
    await clock.advance(10_000);
    expect(sent).toHaveLength(5);
    for (let i = 1; i < 5; i++) expect(sent[i].at - sent[i - 1].at).toBeGreaterThanOrEqual(1_000);
  });
  it('counts what other tabs sent, and never forgets its own', async () => {
    const { clock, q, sent, add } = setup();
    await add('first'); q.restore(Array(50).fill(1_000)); // the shared list: 49 of them from another tab
    for (let i = 0; i < 30; i++) void add(`k${i}`);
    await clock.advance(1_000);
    expect(sent).toHaveLength(1 + 5); expect(q.left).toBe(0); // 55 - 50
    q.restore([]); expect(q.left).toBe(0);
    await clock.advance(60_000);
    expect(sent).toHaveLength(31);
  });
});

describe('429 and failures', () => {
  it('pauses the whole queue, then retries', async () => {
    const { clock, q, sent, add } = setup({ backoffMs: 5_000 });
    let tries = 0;
    const p = q.add('limited', async () => { if (++tries < 3) throw new Retry(new Error('429'), { pauseAll: true }); return 'ok'; });
    await flush();
    void add('other');
    await clock.advance(4_900); expect(sent).toHaveLength(0); expect(tries).toBe(1);
    await clock.advance(200); expect(tries).toBe(2); // 5 s; the next pause is 10 s
    await clock.advance(9_000); expect(tries).toBe(2);
    await clock.advance(1_100);
    expect(await p).toBe('ok'); expect(sent).toHaveLength(1);
  });
  it('obeys retry-after, and gives up with the real reason', async () => {
    const { clock, q } = setup();
    let tries = 0;
    const p = q.add('x', async () => { tries++; throw new Retry(new Error('busy'), { afterMs: 30_000, pauseAll: true, maxAttempts: 2 }); });
    const failed = expect(p).rejects.toThrow('busy');
    await clock.advance(29_000); expect(tries).toBe(1);
    await clock.advance(2_000); expect(tries).toBe(2);
    await failed;
  });
});

describe('moments that used to break it', () => {
  it('six refusals at once pause like one', async () => {
    const { clock, q } = setup({ backoffMs: 5_000 }), tries: number[] = [];
    const all = Array.from({ length: 6 }, (_, i) => q.add(`k${i}`, async () => { tries.push(clock.now()); if (tries.length <= 6) throw new Retry(new Error('429'), { pauseAll: true }); return i; }));
    await flush(); expect(tries).toHaveLength(6); expect(q.pausedForMs).toBe(5_000);
    await clock.advance(5_001); expect(await Promise.all(all)).toEqual([0, 1, 2, 3, 4, 5]); expect(tries).toHaveLength(12);
  });
  it('a request already sent is finished and handed over, even if nobody waits', async () => {
    const { q } = setup(), a = new AbortController(); let done = (_: string) => {};
    const p = q.add('x', () => new Promise<string>((r) => { done = r; }), { signal: a.signal });
    a.abort(); done('kept'); expect(await p).toBe('kept');
  });
  it('but it is not retried', async () => {
    const { clock, q } = setup(), a = new AbortController(); let tries = 0, fail = (_: Error) => {};
    const p = expect(q.add('x', () => { tries++; return new Promise<string>((_, no) => { fail = no; }); }, { signal: a.signal })).rejects.toMatchObject({ name: 'AbortError' });
    a.abort(); fail(new Retry(new Error('500'))); await p; await clock.advance(60_000); expect(tries).toBe(1); expect(q.queued).toBe(0);
  });
  it('counts sends from before a restart', async () => {
    const { clock, q, sent, add } = setup();
    q.restore([...Array(50).fill(10_000), 70_000, -5]);
    for (let i = 0; i < 30; i++) void add(`k${i}`);
    await clock.advance(49_000); expect(sent).toHaveLength(5); await clock.advance(2_000); expect(sent).toHaveLength(30);
  });
  it('looks at what other tabs sent right before it sends', async () => {
    let ages: number[] = []; const { clock, sent, add } = setup({ recent: () => ages });
    await add('a'); ages = Array(54).fill(2_000); for (let i = 0; i < 5; i++) void add(`k${i}`); await clock.advance(100); expect(sent).toHaveLength(2);
  });
  it('knows how long I have to wait', async () => {
    const { clock, q, add } = setup(); expect(q.waitMs).toBe(0);
    for (let i = 0; i < 55; i++) void add(`k${i}`);
    await clock.advance(20_000); expect(q.waitMs).toBe(40_000); void add('next'); expect(q.queued).toBe(1);
    await clock.advance(40_000); expect(q.queued).toBe(0); expect(q.waitMs).toBe(0);
    const p = q.add('no', async () => { throw new Retry(new Error('429'), { afterMs: 61_000, pauseAll: true, maxAttempts: 1 }); }).catch(() => {}); await flush(); await p; expect(q.waitMs).toBe(61_000);
  });
  it('does not care about the wall clock', () => {
    const before = realClock.now(), wall = Date.now(), spy = vi.spyOn(Date, 'now');
    for (const jump of [-3_600_000, 3_600_000]) { spy.mockReturnValue(wall + jump); expect(Math.abs(realClock.now() - before)).toBeLessThan(5_000); expect(realClock.now()).toBeGreaterThanOrEqual(before); }
    spy.mockRestore();
  });
});

describe('priorities', () => {
  it('serves interactive before progressive', async () => {
    const { clock, sent, add } = setup({ concurrency: 1 });
    void add('a'); void add('slow', PROGRESSIVE); void add('b');
    await clock.advance(100);
    expect(sent.map((s) => s.key)).toEqual(['a', 'b', 'slow']);
  });
  it('background waits for everyone and leaves 20 of the minute free', async () => {
    const { clock, sent, add } = setup();
    for (let i = 0; i < 80; i++) void add(`bg${i}`, BACKGROUND);
    await clock.advance(5_000);
    expect(sent).toHaveLength(35);
    for (let i = 0; i < 20; i++) void add(`me${i}`);
    await clock.advance(10);
    expect(sent.filter((s) => s.key.startsWith('me'))).toHaveLength(20); // no waiting for the user
  });
  it('background never starts while something else is running', async () => {
    const { clock, q, sent, add } = setup();
    let release = () => {};
    void q.add('mine', () => new Promise<void>((r) => { release = r; }));
    void add('bg', BACKGROUND);
    await clock.advance(1_000); expect(sent).toHaveLength(0);
    release(); await clock.advance(1); expect(sent).toHaveLength(1);
  });
  it('a waiting background request moves up when the user asks for the same thing', async () => {
    const { clock, q, sent, add } = setup({ concurrency: 1 });
    let release = () => {};
    void q.add('running', () => new Promise<void>((r) => { release = r; }));
    void add('p1', PROGRESSIVE); void add('same', BACKGROUND); const mine = add('same');
    release(); await clock.advance(10);
    expect(sent.map((s) => s.key)).toEqual(['same', 'p1']); expect(await mine).toBe('same');
  });
});

describe('sharing and dropping', () => {
  it('sends identical requests once', async () => {
    const { sent, add } = setup();
    expect(await Promise.all([add('x'), add('x'), add('x')])).toEqual(['x', 'x', 'x']);
    expect(sent).toHaveLength(1);
  });
  it('drops a waiting request only when nobody wants it any more', async () => {
    const { clock, q, sent, add } = setup({ concurrency: 1 });
    let release = () => {};
    void q.add('running', () => new Promise<void>((r) => { release = r; }));
    const a = new AbortController(), b = new AbortController(), c = new AbortController();
    const gone = expect(add('gone', 0, a.signal)).rejects.toMatchObject({ name: 'AbortError' });
    const left = expect(add('kept', 0, b.signal)).rejects.toMatchObject({ name: 'AbortError' }), stays = add('kept', 0, c.signal);
    expect(q.queued).toBe(2);
    a.abort(); b.abort(); await gone; await left;
    expect(q.queued).toBe(1);
    release(); await clock.advance(10);
    expect(await stays).toBe('kept'); expect(sent.map((s) => s.key)).toEqual(['kept']);
  });
});
