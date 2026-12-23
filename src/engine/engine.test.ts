// @vitest-environment node
/** The site's own API against the stand-in, with the answers a browser would be allowed to read. */
import { afterAll, beforeAll, beforeEach, describe, expect, it, vi } from 'vitest';
import type { Counts, Crate, ReleaseCard, ReleaseDetail, Status, Video } from '@shared/types';
import { byId } from '@shared/countries';
import { call } from '../../tests/as-http';
import { type Fake, startFakeUpstream, STRICT } from '../../tests/fake-upstream';
import { artistById, mainRecordsOf } from '../../tests/fake-upstream/data';
import { api } from './api';
import { anywhere } from './anywhere';
import { ageEverything, forgetEverything, newCtx } from './cache';
import { limits, setToken as keepToken, theToken, upstreams } from './config';
import { stopCounting } from './counts';
import { dealt } from './dig';
import { change } from './crates/shelf';
import { Songs, withoutRepeats } from './songs';

const SECRET = 'SECRETsecretSECRET1234567890';
let fake: Fake;
const logs: string[] = [], shown: string[] = [];
const get = async <T>(path: string) => { const r = await call<T>('GET', path); shown.push(JSON.stringify(r)); return r; };
const setToken = async (t: string) => { try { return { body: await api.connect(t) }; } catch { return { body: await api.status() }; } };
const forget = async () => { await forgetEverything(); Object.assign(dealt, new Songs()); };
const discogsHits = () => fake.hits.filter((h) => h.kind === 'discogs').length;
const until = async <T>(fn: () => Promise<T>, ok: (v: T) => boolean, ms = 10_000): Promise<T> => { const end = Date.now() + ms; for (;;) { const v = await fn(); if (ok(v) || Date.now() > end) return v; await new Promise((r) => setTimeout(r, 50)); } };
const wait = (ms: number) => new Promise((r) => setTimeout(r, ms));

beforeAll(async () => {
  for (const k of ['log', 'error', 'warn'] as const) vi.spyOn(console, k).mockImplementation((...a) => { logs.push(a.map(String).join(' ')); });
  fake = await startFakeUpstream(0, { rateLimit: 100_000, mbGapMs: 0 });
  Object.assign(upstreams, fake.urls); Object.assign(limits, { perMinute: 100_000, musicbrainzGapMs: 15 });
  const real = globalThis.fetch;
  // A browser hides the answer when the header is missing.
  globalThis.fetch = async (...a) => { const res = await real(...a); if (!res.headers.has('access-control-allow-origin')) throw new TypeError('Failed to fetch'); return res; };
});
afterAll(async () => { stopCounting(); await fake.close(); });
beforeEach(async () => { stopCounting(); await wait(20); await forget(); fake.reset(); keepToken(null); await setToken(SECRET); fake.hits.length = 0; });

describe('released here', () => {
  it.each([['country=PA&genre=Latin&decade=1970', 1684, 60], ['country=ET&genre=Jazz&decade=1970', 184, 60], ['country=JP&genre=Funk+%2F+Soul&decade=1980', 18164, 60], ['country=BR&decade=1960', 12989, 60], ['country=TV', 1, 1]] as const)('%s', async (params, total, n) => {
    const { body: c } = await get<Crate>(`/dig?${params}&seed=5`), p = new URLSearchParams(params), decade = Number(p.get('decade'));
    expect(c.total).toBe(total); expect(c.cards).toHaveLength(n); expect(withoutRepeats(c.cards.map((card) => ({ card: { ...card, masterId: null, rawArtist: '' } })))).toHaveLength(n); expect(c.pending).toBe(false); expect(c.searched[0].total).toBe(total);
    for (const x of c.cards) {
      if (decade) { expect(x.year).toBeGreaterThanOrEqual(decade); expect(x.year).toBeLessThanOrEqual(decade + 9); }
      if (p.get('genre')) expect(x.genres).toContain(p.get('genre'));
      expect(x.countryId).toBe(p.get('country')); expect(x).not.toHaveProperty('masterId');
      for (const u of [x.thumb, x.cover]) if (u !== null) expect(u).toMatch(/^https:\/\/i\.discogs\.com\//);
    }
    expect(discogsHits()).toBeLessThanOrEqual(6 + 5); // five are asked once a month: what does Discogs support?
    fake.hits.length = 0; await get(`/dig?${params}&seed=6`); expect(discogsHits()).toBeLessThanOrEqual(6);
  });
  it('gives the same crate for a seed without asking again, and another for a new seed', async () => {
    const a = await get<Crate>('/dig?country=PA&genre=Latin&seed=1'), hits = discogsHits(), b = await get<Crate>('/dig?country=PA&genre=Latin&seed=1'), c = await get<Crate>('/dig?country=PA&genre=Latin&seed=2');
    expect(b.body.cards).toEqual(a.body.cards); expect(b.body.fromCache).toBe(true); expect(a.body.fromCache).toBe(false); expect(hits).toBeGreaterThan(0);
    const first = new Songs(a.body.cards); expect(c.body.cards).toHaveLength(60); expect(c.body.cards.filter((x) => first.has(x))).toHaveLength(0); // the next dig brings other songs
    await forget(); fake.hits.length = 0;
    expect((await get<Crate>('/dig?country=PA&genre=Latin&seed=1')).body.cards.map((x) => x.id)).toEqual(a.body.cards.map((x) => x.id)); // rebuilt from nothing
  });
  it('drops near-miss countries and says the total is approximate', async () => {
    const { body: c } = await get<Crate>('/dig?country=GN&seed=1');
    expect(c.total).toBeGreaterThan(466); expect(c.totalExact).toBe(false); expect(c.cards.length).toBeGreaterThan(40);
    for (const x of c.cards) expect(c.searched.map((s) => s.name)).toContain(x.country);
    await forget(); fake.options.exactCountry = true;
    expect((await get<Crate>('/dig?country=GN&seed=2')).body.totalExact).toBe(true);
  });
  it('counts exactly when every page was seen, near misses or not', async () => {
    const { body: c } = await get<Crate>('/dig?country=GN&seed=1&genre=Jazz');
    expect(c.totalExact).toBe(true); expect(c.repeats).not.toBeNull(); expect(c.cards.length).toBe(Math.min(60, c.total! - c.repeats!));
  });
  it('adds earlier states that fit the decade, and keeps their name on the record', async () => {
    const zaire = (await get<Crate>('/dig?country=CD&decade=1970&seed=1')).body, now = (await get<Crate>('/dig?country=CD&decade=2010&seed=1')).body;
    expect(zaire.searched.map((s) => [s.name, s.historical])).toContainEqual(['Zaire', true]); expect(zaire.cards.some((x) => x.country === 'Zaire' && x.countryId === 'CD')).toBe(true);
    expect(now.searched.map((s) => s.name)).toEqual(['Congo, Democratic Republic of the']);
    const ee = (await get<Crate>('/dig?country=EE&decade=1970&genre=Jazz&seed=1')).body;
    expect(ee.searched.map((s) => s.name)).toEqual(['Estonia', 'USSR']); expect(ee.cards.filter((x) => x.country === 'Estonia').length).toBeGreaterThan(15); expect(ee.cards.some((x) => x.country === 'USSR')).toBe(true);
  });
  it('follows the rarity slider', async () => {
    const mean = async (r: number) => { const { body } = await get<Crate>(`/dig?country=JP&genre=Jazz&decade=1970&seed=3&rarity=${r}`); expect(body.cards).toHaveLength(60); return body.cards.reduce((a, c) => a + (c.rarity.have ?? 0), 0) / 60; };
    const rare = await mean(100), mid = await mean(50), common = await mean(0);
    expect(rare).toBeLessThan(mid); expect(common).toBeGreaterThan(mid * 2);
    await forget(); fake.options.sortWorks = false; fake.options.rateLimit = 100_000;
    const first = await mean(100); expect(first).toBeLessThan(common); // noticed, and still leaning the right way
    fake.hits.length = 0; await get('/dig?country=JP&genre=Jazz&decade=1970&seed=4&rarity=100');
    expect(fake.hits.filter((h) => h.url.includes('sort=have'))).toHaveLength(0);
  });
  it.each(['empty', 'first', 'ignored'] as const)('gets the right totals when Discogs treats ranges as "%s"', async (range) => {
    fake.options.range = range;
    const pa = (await get<Crate>('/dig?country=PA&genre=Latin&decade=1970&seed=1')).body, br = (await get<Crate>('/dig?country=BR&decade=1960&seed=1')).body;
    expect([pa.total, pa.totalExact, pa.cards.length]).toEqual([1684, true, 60]); expect([br.total, br.totalExact, br.cards.length]).toEqual([12989, true, 60]);
    expect(new Set(br.cards.map((c) => c.year)).size).toBeGreaterThan(2);
  });
  it('is right with everything misbehaving at once', async () => {
    Object.assign(fake.options, STRICT);
    for (const [p, total] of [['country=PA&genre=Latin&decade=1970', 1684], ['country=ET&genre=Jazz&decade=1970', 184], ['country=BR&decade=1960&rarity=90', 12989]] as const) {
      const c = (await get<Crate>(`/dig?${p}&seed=1`)).body, d = Number(new URLSearchParams(p).get('decade'));
      expect(c.total, p).toBe(total); expect(c.cards).toHaveLength(60); for (const x of c.cards) { expect(x.year! >= d && x.year! <= d + 9).toBe(true); expect(x.countryId).toBe(new URLSearchParams(p).get('country')); }
    }
    const hr = (await get<Crate>('/dig?country=HR&seed=1')).body; expect(hr.cards).toHaveLength(60); expect(hr.totalExact).toBe(false);
    for (const x of hr.cards) if (x.country === 'Yugoslavia') expect(x.year !== null && x.year <= 1991).toBe(true);
  });
  it('never uses a former state outside its years', async () => {
    for (let seed = 1; seed <= 6; seed++) {
      const hr = (await get<Crate>(`/dig?country=HR&decade=1990&seed=${seed}`)).body;
      expect(hr.cards.some((c) => c.country === 'Croatia')).toBe(true); expect(hr.cards.filter((c) => c.country === 'Yugoslavia').every((c) => c.year === 1990 || c.year === 1991)).toBe(true);
      const il = (await get<Crate>(`/dig?country=IL&seed=${seed}`)).body;
      for (const c of il.cards) if (c.country === 'Palestine') expect(c.year !== null && c.year >= 1920 && c.year <= 1948).toBe(true);
      const cd = (await get<Crate>(`/dig?country=CD&seed=${seed}`)).body;
      for (const c of cd.cards) if (c.country === 'Zaire') expect(c.year === null || (c.year >= 1971 && c.year <= 1997)).toBe(true);
      expect(cd.totalExact).toBe(false);
    }
    const il = (await get<Crate>('/dig?country=IL&seed=1')).body.searched, ps = (await get<Crate>('/dig?country=PS&seed=1')).body;
    expect(il.find((s) => s.name === 'Palestine')!.total).toBeLessThan(ps.total! / 2); expect(ps.cards.some((c) => c.year !== null && c.year > 1990)).toBe(true);
  });
  it('leaves out later Palestine records from the count too, even without year ranges', async () => {
    const mandate = async () => (await get<Crate>('/dig?country=IL&seed=1')).body.searched.find((s) => s.name === 'Palestine')!.total, right = await mandate();
    await forget(); Object.assign(fake.options, STRICT); expect(await mandate()).toBe(right); expect(right).toBeGreaterThan(0);
  });
  it('calls a total exact for a contained name only once exact matching is proven', async () => {
    const jp = async () => (await get<Crate>('/dig?country=JP&genre=Rock&seed=1')).body.totalExact;
    expect(await jp()).toBe(false); await forget(); fake.options.exactCountry = true; expect(await jp()).toBe(true);
  });
  it('passes on unknown owner counts as unknown', async () => {
    const cards = (await Promise.all([1, 2, 3].map((s) => get<Crate>(`/dig?country=PA&seed=${s}`)))).flatMap((r) => r.body.cards), odd = cards.filter((c) => c.rarity.have === null);
    expect(odd.length).toBeGreaterThan(0); expect(odd[0].rarity).toMatchObject({ want: null, tier: 'unknown', score: 50 }); expect((await get<ReleaseDetail>(`/release/${odd[0].id}`)).body.rarity.tier).toBe('unknown');
  });
  it('is honest about thin crates and offers real ways out', async () => {
    const { body: c } = await get<Crate>('/dig?country=TV&genre=Pop&decade=1970&seed=1');
    expect(c).toMatchObject({ cards: [], total: 0, sparse: true });
    const ids = c.widen.map((w) => w.id);
    expect(ids).toEqual(expect.arrayContaining(['artists', 'near-FJ'])); expect(c.widen.find((w) => w.id === 'all')?.total).toBe(1); expect(c.widen.find((w) => w.id === 'near-FJ')?.total).toBeNull(); // unknown stays unknown
    expect(c.widen.every((w) => w.total !== 0)).toBe(true);
    expect((await get<Crate>('/dig?country=PA&genre=Latin&seed=1')).body).toMatchObject({ sparse: false, widen: [] });
  });
  it('handles a country Discogs does not have', async () => {
    const { body: c } = await get<Crate>('/dig?country=FM&seed=1');
    expect(c).toMatchObject({ cards: [], total: 0, sparse: true, searched: [] }); expect(c.notice).toContain('Micronesia'); expect(discogsHits()).toBe(0);
  });
  it('refuses a country that is not there', async () => { for (const p of ['/dig?country=ZZ', '/dig?country=constructor', '/dig']) expect((await get(p)).status, p).toBe(400); });
});

describe('when things go wrong', () => {
  it('uses old searches and says so when offline', async () => {
    const seen = (await get<Crate>('/dig?country=PA&genre=Latin&seed=1')).body;
    fake.options.offline = true;
    const c = (await get<Crate>('/dig?country=PA&genre=Latin&seed=2')).body;
    expect(c.cards.length).toBeGreaterThan(0); expect(c.fromCache).toBe(true); expect(c.notice).toMatch(/already saved|copy saved on|fewer pages/); expect(c.total).toBe(seen.total);
    const none = await get('/dig?country=KE&genre=Jazz&seed=1');
    expect(none.status).toBe(503); expect(none.error?.code).toBe('offline');
    expect((await get<Status>('/status')).body.discogs).toMatchObject({ ok: false });
    fake.options.offline = false;
    expect((await get('/dig?country=KE&genre=Jazz&seed=1')).status).toBe(200);
  });
  it('serves an outdated copy when Discogs fails', async () => {
    const { body } = await get<Crate>('/dig?country=TV&seed=1'), id = body.cards[0].id;
    await get(`/release/${id}`);
    await ageEverything(9_000_000_000);
    fake.options.offline = true;
    const again = (await get<Crate>('/dig?country=TV&seed=1')).body;
    expect(again.cards).toHaveLength(1); expect(again.notice).toMatch(/saved on \d+ \w+ 2026/);
    expect((await get<ReleaseDetail>(`/release/${id}`)).body).toMatchObject({ id, notice: expect.stringMatching(/did not answer.*saved on/) });
    expect((await get<{ notice: string }>('/random?country=TV')).body.notice).toMatch(/saved on/);
    fake.options.offline = false; expect((await get<ReleaseDetail>(`/release/${id}`)).body.notice).toBeNull(); expect((await get<{ notice: null }>('/random?country=TV')).body.notice).toBeNull();
  });
  it('pulls a saved record when offline, and says so', async () => {
    await get('/dig?country=PA&genre=Latin&seed=1'); fake.options.offline = true;
    for (let i = 0; i < 4; i++) { const r = (await get<{ card: ReleaseCard; notice: string }>('/random?country=PA&genre=Latin&decade=1970')).body; expect(r.card.genres).toContain('Latin'); expect(r.notice).toMatch(/already saved/); }
  });
  it('keeps the answer of a request that was already sent when I move on', async () => {
    fake.options.latency = 150;
    await api.release(61258700001, AbortSignal.timeout(50)).catch(() => {}); await wait(400);
    fake.hits.length = 0; expect((await get<ReleaseDetail>('/release/61258700001')).body.id).toBe(61258700001); expect(fake.hits).toHaveLength(0);
  });
  it('waits and tries again after a 429 it cannot even read, and after a 500', async () => {
    expect((await get<Crate>('/dig?country=PA&genre=Rock&seed=1')).body.cards.length).toBeGreaterThan(0); // the token works
    fake.options.fail429 = 1;
    expect((await get<Crate>('/dig?country=TV&seed=1')).body.cards).toHaveLength(1); expect(fake.hits.some((h) => h.status === 429)).toBe(true);
    await forget(); fake.options.fail500 = 1;
    expect((await get<Crate>('/dig?country=TV&seed=2')).body.cards).toHaveLength(1);
  });
  it('tells a dead line from a refusal', async () => {
    await get('/dig?country=TV&seed=1'); await forget();
    fake.options.offline = true; expect((await get('/dig?country=TV&seed=2')).error?.code).toBe('offline');
    fake.options.offline = false; fake.options.fail429 = 2; expect((await get<Crate>('/dig?country=TV&seed=3')).body.cards).toHaveLength(1);
    await forget(); fake.options.fail429 = 99; expect((await get('/dig?country=TV&seed=4')).error?.code).toBe('bad_token'); // it worked once, but a pause no longer helps: I may have replaced it
  });
  it('answers no_token at once, and still shows the map', async () => {
    await api.disconnect(); fake.hits.length = 0;
    for (const p of ['/dig?country=PA', '/dig?country=PA&mode=artists', '/dig/abc', '/random', '/anywhere', '/release/5', '/counts?genre=Jazz']) { const r = await get(p); expect([r.status, r.error?.code], p).toEqual([401, 'no_token']); }
    expect((await get<Status>('/status')).body).toMatchObject({ token: false, tokenValid: null });
    expect((await get<Counts>('/counts')).body.baselineDate).toBe('2026-12-23'); expect(fake.hits).toHaveLength(0);
  });
  it('does not keep a token Discogs refuses, and stops asking with one that went bad', async () => {
    await expect(api.connect('bad-token-0123456789')).rejects.toMatchObject({ code: 'bad_token' }); expect(theToken()).toBe(SECRET); // the one that works stays
    await expect(api.connect('hello')).rejects.toMatchObject({ code: 'bad_request' });
    expect((await get('/dig?country=TV')).status).toBe(200);
    keepToken('bad-token-0123456789'); await forget(); expect((await get('/dig?country=TV')).error?.code).toBe('bad_token'); fake.hits.length = 0;
    const r = await get('/dig?country=PA'); expect([r.status, r.error?.code]).toEqual([401, 'bad_token']); expect(fake.hits).toHaveLength(0);
    expect((await setToken(SECRET)).body.tokenValid).toBe(true); expect((await get('/dig?country=TV')).status).toBe(200);
  });
  it('shows the token to nobody but Discogs', async () => {
    await get('/dig?country=TV'); await get('/dig?country=ET&mode=artists'); fake.options.offline = true; await get('/dig?country=PA&seed=77'); fake.options.offline = false; fake.options.fail429 = 1; await get('/dig?country=KE&seed=1');
    const cached = await new Promise<unknown[]>((ok) => { const o = indexedDB.open('world-crate'); o.onsuccess = () => { const q = o.result.transaction('cache').objectStore('cache').getAll(); q.onsuccess = () => { ok(q.result); o.result.close(); }; }; });
    expect(cached.length).toBeGreaterThan(2);
    for (const text of [...shown, ...logs, JSON.stringify(cached), ...fake.hits.filter((h) => h.kind !== 'discogs').map((h) => h.url)]) expect(text.includes(SECRET)).toBe(false);
    expect(fake.hits.filter((h) => h.kind === 'musicbrainz').length).toBeGreaterThan(0);
  });
});

describe('no song twice', () => {
  it('leaves repeats out, says how many, and never tops the crate up with them', async () => {
    const seen = new Songs(); let repeats = 0;
    for (const id of ['TJ', 'GY', 'SR', 'BB', 'LS', 'MW']) {
      const { body: c } = await get<Crate>(`/dig?country=${id}&seed=1`), here = new Songs();
      for (const x of c.cards) expect(here.take(x), `${x.artist}: ${x.title}`).toBe(true);
      if (c.repeats !== null) { repeats += c.repeats; if (c.total! - c.repeats <= 60) expect(c.cards.length).toBe(c.total! - c.repeats); }
      c.cards.forEach((x) => seen.add(x));
    }
    expect(repeats).toBeGreaterThan(0);
  });
  it('deals other songs on the next dig, until there are none left', async () => {
    const dig = async (seed: number) => (await get<Crate>(`/dig?country=LA&genre=Rock&seed=${seed}`)).body, first = await dig(1), total = first.total! - first.repeats!;
    expect(total).toBeGreaterThan(60); expect(total).toBeLessThan(120);
    const second = await dig(2), had = new Songs(first.cards);
    expect(second.cards.some((x) => had.has(x))).toBe(false); expect(first.cards.length + second.cards.length).toBe(total);
    expect([first.notice, second.notice]).toEqual([null, `These are the last ${second.cards.length} you had not seen yet. The next dig starts over.`]);
    const third = await dig(3); expect(third.cards).toHaveLength(60); expect(third.notice).toBeNull(); // from the top again
  });
  it('holds for artists from here and for single records too', async () => {
    const { body } = await get<Crate>('/dig?country=ET&mode=artists&seed=8'), done = (await until(() => get<Crate>(`/dig/${body.digId}`), (r) => !r.body.pending)).body, here = new Songs();
    expect(done.cards.length).toBeGreaterThan(10); for (const x of done.cards) expect(here.take(x), x.title).toBe(true);
    const pulled = new Songs(); for (let i = 0; i < 25; i++) expect(pulled.take((await get<{ card: ReleaseCard }>('/random?country=PA&genre=Latin&decade=1970')).body.card)).toBe(true);
  });
});

describe('random and anywhere', () => {
  it('finds one record inside the filters', async () => {
    const { body } = await get<{ card: ReleaseCard; countryId: string }>('/random?country=PA&genre=Latin&decade=1970');
    expect(body.countryId).toBe('PA'); expect(body.card).toMatchObject({ country: 'Panama', genres: ['Latin'] });
    expect((await get<{ card: ReleaseCard }>('/random?genre=Reggae&decade=1970')).body.card.genres).toContain('Reggae');
    const none = await get('/random?country=TV&genre=Jazz&decade=1910'); expect([none.status, none.error?.code]).toEqual([404, 'not_found']);
  });
  it('always lands somewhere that exists, and small places get a turn', async () => {
    const places = new Set<string>();
    for (let i = 0; i < 25; i++) { const c = await anywhere(newCtx(0), `s${i}`); expect(c.cards.length).toBeGreaterThan(0); expect(c.filters.genre).not.toBeNull(); expect(c.filters.decade).not.toBeNull(); places.add(c.countryId); }
    expect(places.size).toBeGreaterThan(18);
    expect((await get<Crate>('/anywhere')).body.cards.length).toBeGreaterThan(0);
  });
});

describe('counts', () => {
  it('returns the bundled totals without filters', async () => { const { body } = await get<Counts>('/counts?rarity=80'); expect(body).toMatchObject({ done: 197, total: 197, baselineDate: '2026-12-23' }); expect(body.counts.PA).toBe(12406); expect(discogsHits()).toBe(0); });
  it('answers at once, fills in, and agrees with the crate', async () => {
    const t = Date.now(), first = (await get<Counts>('/counts?genre=Jazz&decade=1970')).body;
    expect(Date.now() - t).toBeLessThan(500); expect(first.total).toBe(197); expect(first.counts.ET).toBeNull(); expect(first.counts.FM).toBe(0); expect(first.baselineDate).toBeNull();
    const done = (await until(() => get<Counts>('/counts?genre=Jazz&decade=1970'), (r) => r.body.done === 197, 20_000)).body;
    expect(done.done).toBe(197); expect(done.counts.ET).toBe(184);
    expect(done.counts.TJ).toBeLessThan(31); expect(fake.hits.some((h) => h.url.includes('country=USSR'))).toBe(false); // the USSR is not Tajikistan's
    for (const id of ['CD', 'TV', 'PA']) expect((await get<Crate>(`/dig?country=${id}&genre=Jazz&decade=1970&seed=1`)).body.total).toBe(done.counts[id]);
  }, 30_000);
  it('starts with the part of the world I am digging in', async () => {
    await get('/dig?country=BO&genre=Jazz&seed=1'); fake.hits.length = 0; fake.options.latency = 15;
    await get('/counts?genre=Jazz'); await new Promise((r) => setTimeout(r, 400));
    const asked = fake.hits.map((h) => new URLSearchParams(h.url.split('?')[1]).get('country')).slice(0, 8);
    expect(asked.length).toBeGreaterThan(4); for (const n of asked) expect(Object.values(byId).find((c) => c.discogs.includes(n!))?.region, n!).toBe('Americas');
  });
  it('drops the old filters when new ones arrive', async () => {
    fake.options.latency = 20;
    await get('/counts?genre=Rock'); await new Promise((r) => setTimeout(r, 100)); await get('/counts?genre=Blues'); await new Promise((r) => setTimeout(r, 60)); fake.hits.length = 0;
    await new Promise((r) => setTimeout(r, 200));
    expect(fake.hits.length).toBeGreaterThan(0); expect(fake.hits.filter((h) => h.url.includes('genre=Rock'))).toHaveLength(0);
  });
});

describe('artists from here', () => {
  it('fills up while polled, with records that really belong to the artists', async () => {
    const first = (await get<Crate>('/dig?country=ET&mode=artists&seed=3')).body;
    expect(first.pending).toBe(true); expect(first.total).toBeNull(); expect(first.artists?.known).toBe(357);
    const done = (await until(() => get<Crate>(`/dig/${first.digId}`), (r) => !r.body.pending)).body;
    expect(done.pending).toBe(false); expect(done.cards.length).toBeGreaterThan(20); expect(done.artists!.checked).toBeGreaterThan(5); expect(done.cards.slice(0, first.cards.length)).toEqual(first.cards); // grows at the end only
    // Every card must be in the discography of its artist: no namesakes, longer names or shared variations.
    for (const c of done.cards) { const k = /ET(\d+)/.exec(c.artist)?.[1], who = artistById((Object.values(byId).sort((a, b) => a.name.localeCompare(b.name, 'en')).findIndex((x) => x.id === 'ET') + 1) * 100_000 + Number(k)); expect(mainRecordsOf(who!).some((r) => r.id === c.id), c.artist).toBe(true); }
    expect(done.cards.some((c) => c.artist.includes('Guest'))).toBe(true); // joint records are found by id
    expect(done.notice).toMatch(/\d+ of the \d+ artists checked w(as|ere) skipped, because MusicBrainz has no link/);
    expect(done.cards.some((c) => c.country !== 'Ethiopia')).toBe(true);
    expect((await get<Crate>('/dig?country=ET&mode=artists&seed=3')).body).toMatchObject({ pending: false, fromCache: true });
  });
  it('keeps only exact sole credits when there is no discography', async () => {
    fake.options.goneArtists = true;
    const { body } = await get<Crate>('/dig?country=ET&mode=artists&seed=41'), done = (await until(() => get<Crate>(`/dig/${body.digId}`), (r) => !r.body.pending)).body;
    expect(done.cards.length).toBeGreaterThan(5); for (const c of done.cards) expect(c.artist).toMatch(/ ET\d+$/); for (const c of done.cards) expect(c.artist).not.toMatch(/Fire|Friends/);
  });
  it('keeps the filters', async () => {
    const { body } = await get<Crate>('/dig?country=PA&mode=artists&genre=Latin&seed=1');
    const done = (await until(() => get<Crate>(`/dig/${body.digId}`), (r) => !r.body.pending)).body;
    expect(done.cards.length).toBeGreaterThan(0); for (const c of done.cards) expect(c.genres).toContain('Latin');
  });
  it('survives MusicBrainz shedding load, HTML included', async () => {
    fake.options.fail503 = 1; fake.options.retryAfter = 1; fake.options.fail504 = 1;
    const { body } = await get<Crate>('/dig?country=TV&mode=artists&seed=1');
    const done = (await until(() => get<Crate>(`/dig/${body.digId}`), (r) => !r.body.pending)).body;
    expect(done.artists).toEqual({ checked: 2, known: 2 }); expect(done.sparse).toBe(done.cards.length < 12);
  }, 15_000);
  it('stops when nobody polls, and picks up again', async () => {
    fake.options.latency = 40;
    const { body } = await get<Crate>('/dig?country=JP&mode=artists&genre=Jazz&seed=9'), real = performance.now.bind(performance);
    const skew = vi.spyOn(performance, 'now').mockImplementation(() => real() + 16_000);
    await new Promise((r) => setTimeout(r, 400)); fake.hits.length = 0; await new Promise((r) => setTimeout(r, 300));
    expect(fake.hits).toHaveLength(0);
    await get(`/dig/${body.digId}`); await new Promise((r) => setTimeout(r, 200));
    expect(fake.hits.length).toBeGreaterThan(0); skew.mockRestore();
  });
  it('gives one random record', async () => { expect((await get<{ card: ReleaseCard }>('/random?country=ET&mode=artists')).body.card.artist).toMatch(/ ET\d+/); }, 15_000);
  it('says when a crate is gone', async () => { expect((await get('/dig/nothing')).error?.code).toBe('not_found'); });
});

describe('records and videos', () => {
  it('opens a record and remembers pasted links', async () => {
    const id = (await get<Crate>('/dig?country=PA&genre=Latin&decade=1970&seed=1')).body.cards[0].id, r = (await get<ReleaseDetail>(`/release/${id}`)).body;
    expect(r.id).toBe(id); expect(r.tracks.length).toBeGreaterThan(0); expect(r.discogsUrl).toBe(`https://www.discogs.com/release/${id}`);
    for (const [k, v] of Object.entries(r.trackVideos)) expect(v.video.title).toContain(r.tracks[Number(k)].title.replace(' (Instrumental)', ''));
    const v = await call<Video>('PUT', `/videos/${id}/0`, { url: 'https://youtu.be/dQw4w9WgXcQ' }); expect(v.body).toEqual({ youtubeId: 'dQw4w9WgXcQ', title: 'TEST video dQw4w9WgXcQ', seconds: null });
    const whole = await call<Video>('PUT', `/videos/${id}/${encodeURIComponent('*')}`, { url: 'GONEw9WgXcQ' }); expect(whole.body.title).toBe('Pasted link');
    fake.hits.length = 0;
    const again = (await get<ReleaseDetail>(`/release/${id}`)).body; expect(again.trackVideos['0']).toMatchObject({ source: 'pasted', video: { youtubeId: 'dQw4w9WgXcQ' } }); expect(again.trackVideos['*'].source).toBe('pasted'); expect(fake.hits).toHaveLength(0);
    expect((await call('DELETE', `/videos/${id}/0`)).status).toBe(204); await change(() => {}); expect((await get<ReleaseDetail>(`/release/${id}`)).body.trackVideos['0']?.source).not.toBe('pasted');
    for (const [p, url] of [[`/videos/${id}/0`, 'https://vimeo.com/1'], [`/videos/${id}/x`, 'dQw4w9WgXcQ'], ['/videos/0/0', 'dQw4w9WgXcQ']]) expect((await call('PUT', p, { url })).status).toBe(400);
    expect((await get('/release/999999999999')).error?.code).toBe('not_found');
  });
});
