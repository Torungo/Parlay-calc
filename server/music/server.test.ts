// @vitest-environment node
/** The real routes against the stand-in, over real HTTP. */
import { mkdtempSync, readdirSync, readFileSync, writeFileSync } from 'node:fs';
import type { AddressInfo } from 'node:net';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import express from 'express';
import { afterAll, beforeAll, beforeEach, describe, expect, it, vi } from 'vitest';
import type { Counts, Crate, ReleaseCard, ReleaseDetail, Status, Video } from '../../shared/types';
import { byId } from '../../shared/countries';
import { type Fake, startFakeUpstream, STRICT } from '../../tests/fake-upstream';
import { artistById, mainRecordsOf } from '../../tests/fake-upstream/data';

const SECRET = 'SECRETsecretSECRET1234567890', dir = mkdtempSync(join(tmpdir(), 'wc-')), envFile = join(dir, 'token.env');
let fake: Fake, base = '', close = () => {}, db: typeof import('../lib/db').db, stop: () => void;
const bodies: string[] = [], logs: string[] = [];
const setToken = async (t: string) => { writeFileSync(envFile, `DISCOGS_TOKEN=${t}`); delete process.env.DISCOGS_TOKEN; return call<Status>('POST', '/status/recheck'); };
async function call<T>(method: string, path: string, body?: unknown): Promise<{ status: number; body: T; error?: { code: string; message: string } }> {
  const r = await fetch(base + path, { method, headers: body ? { 'content-type': 'application/json' } : {}, body: body ? JSON.stringify(body) : undefined }), text = await r.text();
  bodies.push(text, JSON.stringify([...r.headers]));
  const j = text ? JSON.parse(text) : undefined;
  return { status: r.status, body: j as T, error: j?.error };
}
const get = <T>(path: string) => call<T>('GET', path);
const forget = () => db.exec('DELETE FROM music_cache; DELETE FROM music_totals; DELETE FROM music_meta;');
const discogsHits = () => fake.hits.filter((h) => h.kind === 'discogs').length;
const until = async <T>(fn: () => Promise<T>, ok: (v: T) => boolean, ms = 10_000): Promise<T> => { const end = Date.now() + ms; for (;;) { const v = await fn(); if (ok(v) || Date.now() > end) return v; await new Promise((r) => setTimeout(r, 50)); } };

beforeAll(async () => {
  for (const k of ['log', 'error', 'warn'] as const) vi.spyOn(console, k).mockImplementation((...a) => { logs.push(a.map(String).join(' ')); });
  fake = await startFakeUpstream(0, { rateLimit: 100_000 });
  Object.assign(process.env, fake.env, { WORLD_CRATE_DATA: dir, WORLD_CRATE_TEST_RATE: '100000', WORLD_CRATE_TEST_MB_GAP: '15', WORLD_CRATE_ENV_FILE: envFile });
  writeFileSync(envFile, `DISCOGS_TOKEN=${SECRET}`);
  const app = express();
  app.use(express.json());
  app.use('/api', (await import('./router')).musicRouter);
  app.use((await import('../lib/http')).errorHandler);
  ({ db } = await import('../lib/db')); ({ stopCounting: stop } = await import('./counts'));
  const s = app.listen(0, '127.0.0.1');
  await new Promise((r) => s.once('listening', r));
  base = `http://127.0.0.1:${(s.address() as AddressInfo).port}/api`; close = () => { s.closeAllConnections(); s.close(); };
});
afterAll(async () => { stop(); close(); await fake.close(); });
beforeEach(async () => { stop(); forget(); fake.reset(); await setToken(SECRET); fake.hits.length = 0; });

describe('released here', () => {
  it.each([['country=PA&genre=Latin&decade=1970', 1684, 60], ['country=ET&genre=Jazz&decade=1970', 184, 60], ['country=JP&genre=Funk+%2F+Soul&style=Funk&decade=1980', 3674, 60], ['country=JP&genre=Funk+%2F+Soul&decade=1980', 18164, 60], ['country=BR&decade=1960', 12989, 60], ['country=TV', 1, 1]])('%s', async (params, total, n) => {
    const { body: c } = await get<Crate>(`/dig?${params}&seed=5`), p = new URLSearchParams(params), decade = Number(p.get('decade'));
    expect(c.total).toBe(total); expect(c.cards).toHaveLength(n); expect(new Set(c.cards.map((x) => x.id)).size).toBe(n); expect(c.pending).toBe(false); expect(c.searched[0].total).toBe(total);
    for (const x of c.cards) {
      if (decade) { expect(x.year).toBeGreaterThanOrEqual(decade); expect(x.year).toBeLessThanOrEqual(decade + 9); }
      if (p.get('genre')) expect(x.genres).toContain(p.get('genre'));
      expect(x.countryId).toBe(p.get('country')); expect(x).not.toHaveProperty('masterId');
      for (const u of [x.thumb, x.cover]) if (u !== null) expect(u).toMatch(/^\/api\/img\?u=https%3A%2F%2Fi\.discogs\.com/);
    }
    expect(discogsHits()).toBeLessThanOrEqual(6 + 5); // five are asked once a month: what does Discogs support?
    fake.hits.length = 0; await get(`/dig?${params}&seed=6`); expect(discogsHits()).toBeLessThanOrEqual(6);
  });
  it('gives the same crate for a seed without asking again, and another for a new seed', async () => {
    const a = await get<Crate>('/dig?country=PA&genre=Latin&seed=1'), hits = discogsHits(), b = await get<Crate>('/dig?country=PA&genre=Latin&seed=1'), c = await get<Crate>('/dig?country=PA&genre=Latin&seed=2');
    expect(b.body.cards).toEqual(a.body.cards); expect(b.body.fromCache).toBe(true); expect(a.body.fromCache).toBe(false); expect(hits).toBeGreaterThan(0);
    expect(c.body.cards.filter((x) => a.body.cards.some((y) => y.id === x.id)).length).toBeLessThan(40);
    forget(); fake.hits.length = 0;
    expect((await get<Crate>('/dig?country=PA&genre=Latin&seed=1')).body.cards.map((x) => x.id)).toEqual(a.body.cards.map((x) => x.id)); // rebuilt from nothing
  });
  it('drops near-miss countries and says the total is approximate', async () => {
    const { body: c } = await get<Crate>('/dig?country=GN&seed=1');
    expect(c.total).toBeGreaterThan(466); expect(c.totalExact).toBe(false); expect(c.cards.length).toBeGreaterThan(40);
    for (const x of c.cards) expect(c.searched.map((s) => s.name)).toContain(x.country);
    forget(); fake.options.exactCountry = true;
    expect((await get<Crate>('/dig?country=GN&seed=2')).body.totalExact).toBe(true);
  });
  it('counts exactly when every page was seen, near misses or not', async () => {
    const { body: c } = await get<Crate>('/dig?country=GN&seed=1&genre=Jazz');
    expect(c.totalExact).toBe(true); expect(c.cards.length).toBe(Math.min(60, c.total!));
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
    forget(); fake.options.sortWorks = false; fake.options.rateLimit = 100_000;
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
    for (const [p, total] of [['country=PA&genre=Latin&decade=1970', 1684], ['country=ET&genre=Jazz&decade=1970', 184], ['country=BR&decade=1960&rarity=90', 12989], ['country=JP&genre=Funk+%2F+Soul&style=Funk&decade=1980&rarity=10', 3674]] as const) {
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
    forget(); Object.assign(fake.options, STRICT); expect(await mandate()).toBe(right); expect(right).toBeGreaterThan(0);
  });
  it('calls a total exact for a contained name only once exact matching is proven', async () => {
    const jp = async () => (await get<Crate>('/dig?country=JP&genre=Rock&seed=1')).body.totalExact;
    expect(await jp()).toBe(false); forget(); fake.options.exactCountry = true; expect(await jp()).toBe(true);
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
  it('refuses nonsense', async () => { for (const p of ['/dig?country=ZZ', '/dig?country=constructor', '/dig', '/dig?country=PA&genre=Polka', '/dig?country=PA&decade=1975', '/dig?country=PA&mode=x', '/dig?country=PA&seed=abc', '/dig?country=PA&country=ET', '/release/abc', '/release/0']) expect((await get(p)).status, p).toBe(400); });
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
    db.exec('UPDATE music_cache SET at = at - 9000000000; UPDATE music_totals SET at = at - 9000000000;');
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
  it('keeps the answer of a request that was already sent when the browser leaves', async () => {
    fake.options.latency = 150;
    await fetch(`${base}/release/61258700001`, { signal: AbortSignal.timeout(50) }).catch(() => {}); await new Promise((r) => setTimeout(r, 400));
    fake.hits.length = 0; expect((await get<ReleaseDetail>('/release/61258700001')).body.id).toBe(61258700001); expect(fake.hits).toHaveLength(0);
  });
  it('retries a 429 and a 500', async () => {
    fake.options.fail429 = 1; fake.options.retryAfter = 1;
    expect((await get<Crate>('/dig?country=TV&seed=1')).body.cards).toHaveLength(1); expect(fake.hits.some((h) => h.status === 429)).toBe(true);
    forget(); fake.options.fail500 = 1;
    expect((await get<Crate>('/dig?country=TV&seed=2')).body.cards).toHaveLength(1);
  });
  it('answers no_token at once, and still shows the map', async () => {
    await setToken(''); fake.hits.length = 0;
    for (const p of ['/dig?country=PA', '/dig?country=PA&mode=artists', '/dig/abc', '/random', '/anywhere', '/release/5', '/counts?genre=Jazz']) { const r = await get(p); expect([r.status, r.error?.code], p).toEqual([401, 'no_token']); }
    expect((await get<Status>('/status')).body).toMatchObject({ token: false, tokenValid: null });
    expect((await get<Counts>('/counts')).body.baselineDate).toBe('2026-12-23'); expect(fake.hits).toHaveLength(0);
  });
  it('answers bad_token, stops asking, and recovers after a recheck', async () => {
    expect((await setToken('bad-token')).body).toMatchObject({ token: true, tokenValid: false }); fake.hits.length = 0;
    const r = await get('/dig?country=PA'); expect([r.status, r.error?.code]).toEqual([401, 'bad_token']); expect(fake.hits).toHaveLength(0);
    expect((await setToken(SECRET)).body.tokenValid).toBe(true); expect((await get('/dig?country=TV')).status).toBe(200);
  });
  it('never lets the token out', async () => {
    await get('/dig?country=TV'); await setToken(`bad${SECRET}`); await get('/dig?country=PA'); await setToken(`${SECRET}\u00e9`); await get('/dig?country=PA'); // a value fetch would quote in its error
    fake.options.offline = true; await setToken(SECRET); await get('/dig?country=PA&seed=77');
    db.exec('PRAGMA wal_checkpoint(TRUNCATE)');
    const files = (readdirSync(dir, { recursive: true }) as string[]).filter((f) => /world-crate/.test(f)).map((f) => readFileSync(join(dir, f), 'latin1'));
    for (const text of [...bodies, ...logs, ...fake.hits.map((h) => h.url), ...files]) expect(text.includes(SECRET)).toBe(false);
    expect(bodies.length).toBeGreaterThan(50);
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
    const { anywhere } = await import('./anywhere'), { newCtx } = await import('./cache'), places = new Set<string>();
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

describe('records, videos and covers', () => {
  it('opens a record and remembers pasted links', async () => {
    const id = (await get<Crate>('/dig?country=PA&genre=Latin&decade=1970&seed=1')).body.cards[0].id, r = (await get<ReleaseDetail>(`/release/${id}`)).body;
    expect(r.id).toBe(id); expect(r.tracks.length).toBeGreaterThan(0); expect(r.discogsUrl).toBe(`https://www.discogs.com/release/${id}`);
    for (const [k, v] of Object.entries(r.trackVideos)) expect(v.video.title).toContain(r.tracks[Number(k)].title.replace(' (Instrumental)', ''));
    const v = await call<Video>('PUT', `/videos/${id}/0`, { url: 'https://youtu.be/dQw4w9WgXcQ' }); expect(v.body).toEqual({ youtubeId: 'dQw4w9WgXcQ', title: 'TEST video dQw4w9WgXcQ', seconds: null });
    const whole = await call<Video>('PUT', `/videos/${id}/${encodeURIComponent('*')}`, { url: 'GONEw9WgXcQ' }); expect(whole.body.title).toBe('Pasted link');
    fake.hits.length = 0;
    const again = (await get<ReleaseDetail>(`/release/${id}`)).body; expect(again.trackVideos['0']).toMatchObject({ source: 'pasted', video: { youtubeId: 'dQw4w9WgXcQ' } }); expect(again.trackVideos['*'].source).toBe('pasted'); expect(fake.hits).toHaveLength(0);
    expect((await call('DELETE', `/videos/${id}/0`)).status).toBe(204); expect((await get<ReleaseDetail>(`/release/${id}`)).body.trackVideos['0']?.source).not.toBe('pasted');
    for (const [p, url] of [[`/videos/${id}/0`, 'https://vimeo.com/1'], [`/videos/${id}/x`, 'dQw4w9WgXcQ'], ['/videos/abc/0', 'dQw4w9WgXcQ']]) expect((await call('PUT', p, { url })).status).toBe(400);
    expect((await get('/release/999999999999')).error?.code).toBe('not_found');
  });
  it('serves covers from disk after the first time, and only covers', async () => {
    const cover = (await get<Crate>('/dig?country=PA&seed=1')).body.cards.find((c) => c.thumb)!.thumb!.replace('/api', ''), img = (u: string) => fetch(base + u);
    fake.hits.length = 0;
    const [a, b] = await Promise.all([img(cover), img(cover)]), c = await img(cover);
    expect([a.status, b.status, c.status]).toEqual([200, 200, 200]); expect(a.headers.get('content-type')).toBe('image/png'); expect(a.headers.get('cache-control')).toContain('immutable');
    expect(Buffer.from(await a.arrayBuffer()).equals(Buffer.from(await c.arrayBuffer()))).toBe(true); expect(fake.hits.filter((h) => h.kind === 'image')).toHaveLength(1);
    const code = async (u: string) => (await img(`/img?u=${encodeURIComponent(u)}`)).status;
    expect(await code('https://example.com/a.png')).toBe(400); expect((await img('/img')).status).toBe(400);
    expect(await code('https://i.discogs.com/redirect-away')).toBe(502); expect(await code('https://i.discogs.com/html')).toBe(502); expect(await code('https://i.discogs.com/huge')).toBe(502); expect(await code('https://i.discogs.com/none.png')).toBe(404);
  });
});
