/**
 * One rate-limited priority queue, used twice (Discogs and MusicBrainz).
 *
 * - Moving window: at most `capacity` sends in any `windowMs`. Capacity keeps a margin below the published limit.
 * - Discogs' own count is in headers that a web page may not read, so ours has to be right. `restore()` adds what was sent
 *   before a reload and by other tabs.
 * - A job may throw `Retry`. With `pauseAll` the whole queue waits, because a 429 is about all of us.
 * - Background jobs run only when nothing else is waiting or running, and `backgroundReserve` sends stay free.
 * - Same key while waiting or running = same request. A job whose waiters have all left is dropped before it is sent.
 * - Once sent, a request is paid for: leaving no longer cancels it, so the caller still gets to cache the answer.
 */
/** `now` must only ever move forward. The wall clock does not: a daylight or time server change would stall or flood the queue. */
export type Clock = { now(): number; setTimeout(fn: () => void, ms: number): unknown; clearTimeout(h: unknown): void };
export const realClock: Clock = { now: () => performance.now(), setTimeout: (f, ms) => setTimeout(f, ms), clearTimeout: (h) => clearTimeout(h as ReturnType<typeof setTimeout>) };

export const INTERACTIVE = 0, PROGRESSIVE = 1, BACKGROUND = 2;
export type Priority = 0 | 1 | 2;

export class Retry extends Error {
  constructor(public reason: Error, public opts: { afterMs?: number | null; pauseAll?: boolean; maxAttempts?: number } = {}) { super('retry'); }
}
export const abortError = (): Error => new DOMException('No longer needed', 'AbortError');
export const isAbort = (e: unknown): boolean => (e as Error | null)?.name === 'AbortError';

type Waiter = { resolve(v: unknown): void; reject(e: unknown): void; gone(): boolean; leave(): void };
type Job = { key: string; run: () => Promise<unknown>; priority: Priority; seq: number; attempts: number; /** which pause it was sent after */ epoch: number; notBefore: number; running: boolean; waiters: Set<Waiter> };
export type QueueOptions = {
  limit: number; windowMs: number; margin?: number; backgroundReserve?: number; concurrency?: number;
  backoffMs?: number; maxBackoffMs?: number; clock?: Clock;
  onSend?: () => void;
  /** Ages of every send of the last minute, from all tabs. Looked up right before each send. */
  recent?: () => number[];
};

export class RateQueue {
  private jobs = new Map<string, Job>();
  private log: number[] = []; // send times inside the window, oldest first
  private pausedUntil = 0;
  private pauses = 0;
  private epoch = 0;
  private seq = 0;
  private timer: unknown = null;
  private clock: Clock;

  constructor(private o: QueueOptions) { this.clock = o.clock ?? realClock; }

  /** All sends of the last minute, as how long ago each was: from before a reload, and from other tabs. Only ever adds. */
  restore(agesMs: number[]): void {
    const now = this.clock.now(), known = agesMs.filter((a) => a >= 0 && a < this.o.windowMs).map((a) => now - a).sort((a, b) => a - b);
    this.prune();
    if (known.length > this.log.length) this.log = known;
  }

  get left(): number { this.prune(); return Math.max(0, this.capacity - this.log.length); }
  get capacity(): number { return Math.max(1, this.o.limit - (this.o.margin ?? Math.max(2, Math.ceil(this.o.limit / 12)))); }
  get queued(): number { let n = 0; for (const j of this.jobs.values()) if (!j.running) n++; return n; }
  /** How long before something I ask for now can be sent. */
  get waitMs(): number {
    this.prune();
    const now = this.clock.now(), over = this.log.length - this.capacity;
    return Math.max(0, this.pausedUntil - now, over >= 0 ? this.log[over] + this.o.windowMs - now : 0);
  }
  get pausedForMs(): number { return Math.max(0, this.pausedUntil - this.clock.now()); }

  add<T>(key: string, run: () => Promise<T>, opts: { priority?: Priority; signal?: AbortSignal } = {}): Promise<T> {
    const priority = opts.priority ?? INTERACTIVE;
    if (opts.signal?.aborted) return Promise.reject(abortError());
    let job = this.jobs.get(key);
    if (!job) { job = { key, run, priority, seq: this.seq++, attempts: 0, epoch: 0, notBefore: 0, running: false, waiters: new Set() }; this.jobs.set(key, job); }
    else if (priority < job.priority) job.priority = priority; // someone in a hurry joined
    const mine = job;
    return new Promise<T>((resolve, reject) => {
      const onAbort = () => {
        if (mine.running) return; // already sent: let the answer arrive and be kept
        w.leave(); reject(abortError());
        if (!mine.waiters.size) { this.jobs.delete(key); this.pump(); }
      };
      const w: Waiter = {
        resolve: (v) => { w.leave(); resolve(v as T); },
        reject: (e) => { w.leave(); reject(e); },
        gone: () => opts.signal?.aborted ?? false,
        leave: () => { mine.waiters.delete(w); opts.signal?.removeEventListener('abort', onAbort); },
      };
      mine.waiters.add(w);
      opts.signal?.addEventListener('abort', onAbort, { once: true });
      this.pump();
    });
  }

  private prune() { const old = this.clock.now() - this.o.windowMs; while (this.log.length && this.log[0] <= old) this.log.shift(); }

  private pump(): void {
    if (this.timer !== null) { this.clock.clearTimeout(this.timer); this.timer = null; }
    for (;;) {
      const now = this.clock.now();
      this.prune();
      let next: Job | null = null, wake = Infinity, foreground = false, active = 0, activeBackground = 0;
      for (const j of this.jobs.values()) {
        if (j.running) { active++; if (j.priority === BACKGROUND) activeBackground++; else foreground = true; continue; }
        if (j.priority !== BACKGROUND) foreground = true;
        if (j.notBefore > now) { wake = Math.min(wake, j.notBefore); continue; }
        if (!next || j.priority < next.priority || (j.priority === next.priority && j.seq < next.seq)) next = j;
      }
      if (next && this.pausedUntil > now) { wake = this.pausedUntil; next = null; }
      if (next && this.o.recent) this.restore(this.o.recent());
      if (next) {
        const background = next.priority === BACKGROUND;
        // Background yields to any other work, one at a time. Finishing work pumps again, so no timer is needed.
        if (background ? foreground || activeBackground > 0 : active - activeBackground >= (this.o.concurrency ?? 6)) next = null;
        else {
          const allowed = Math.max(background ? 0 : 1, this.capacity - (background ? this.o.backgroundReserve ?? 0 : 0));
          if (this.log.length >= allowed) { wake = Math.min(wake, (this.log[this.log.length - allowed] ?? now) + this.o.windowMs); next = null; }
        }
      }
      if (!next) {
        if (wake !== Infinity) this.timer = this.clock.setTimeout(() => { this.timer = null; this.pump(); }, Math.max(1, wake - now));
        return;
      }
      this.log.push(now);
      this.o.onSend?.();
      next.running = true; next.epoch = this.epoch;
      void this.execute(next);
    }
  }

  private async execute(job: Job): Promise<void> {
    job.attempts++;
    try {
      const v = await job.run();
      if (job.epoch === this.epoch) this.pauses = 0;
      this.finish(job, (w) => w.resolve(v));
    } catch (e) {
      if (!(e instanceof Retry)) this.finish(job, (w) => w.reject(e));
      else if (job.attempts >= (e.opts.maxAttempts ?? 5)) { if (e.opts.pauseAll) this.pause(e, job); this.finish(job, (w) => w.reject(e.reason)); }
      else {
        if (e.opts.pauseAll) this.pause(e, job);
        else job.notBefore = this.clock.now() + (e.opts.afterMs ?? this.backoff(job.attempts));
        job.running = false; // keeps its place in line
        for (const w of [...job.waiters]) if (w.gone()) w.reject(abortError());
        if (!job.waiters.size) this.jobs.delete(job.key);
      }
    }
    this.pump();
  }
  private pause(e: Retry, job: Job) {
    // Several requests refused at the same moment are one refusal. Only a request sent after the last pause makes the next one longer.
    if (job.epoch !== this.epoch) { if (e.opts.afterMs) this.pausedUntil = Math.max(this.pausedUntil, this.clock.now() + e.opts.afterMs); return; }
    this.epoch++; this.pauses++;
    this.pausedUntil = Math.max(this.pausedUntil, this.clock.now() + (e.opts.afterMs ?? this.backoff(this.pauses)));
  }
  private backoff(n: number) { return Math.min(this.o.maxBackoffMs ?? 60_000, (this.o.backoffMs ?? 5_000) * 2 ** (n - 1)); }
  private finish(job: Job, tell: (w: Waiter) => void) { this.jobs.delete(job.key); for (const w of [...job.waiters]) tell(w); }
}
