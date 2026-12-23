/**
 * A stand-in for Discogs, MusicBrainz, Discogs' image host and YouTube oEmbed, for tests and for looking at the app.
 *
 * Whole app against it:   npx tsx tests/fake-upstream/app.ts <port>        (see app.ts for its options)
 * Only the stand-in:      npx tsx tests/fake-upstream/run.ts <port>        (prints the environment the real server needs)
 * From a test:            const fake = await startFakeUpstream(0); Object.assign(process.env, fake.env)
 *
 * The real server accepts these addresses only when NODE_ENV=test.
 *
 * Change its behaviour while it runs, with `fake.options` or over HTTP (values as below):
 *   curl -X POST localhost:<port>/__control -d '{"offline":true}'
 *   curl localhost:<port>/__stats        requests so far, by kind
 *
 * Tokens: anything is accepted except a missing one (401) and one that starts with "bad" (401).
 */
import { createServer, type IncomingMessage, type ServerResponse } from 'node:http';
import type { AddressInfo } from 'node:net';
import { sleeve } from './art';
import { artistById, artistFor, colorText, find, mainRecordsOf, mix, peopleCount, type Rec, recordById, recordsOf, trackTitle } from './data';

export type FakeOptions = {
  offline: boolean; // drop every connection
  latency: number; // ms before every answer
  rateLimit: number; // Discogs requests per moving minute
  fail429: number; // answer this many Discogs requests with 429
  fail500: number; // answer this many Discogs requests with 500
  fail503: number; // MusicBrainz sheds load with 503 this many times
  fail504: number; // MusicBrainz answers with an HTML page this many times
  retryAfter: number | null; // seconds, sent with 429 and 503
  exactCountry: boolean; // false = "Guinea" also finds "Equatorial Guinea"
  sortWorks: boolean; // sort=have
  range: 'works' | 'empty' | 'first' | 'ignored'; // what year=1970-1979 does: finds the decade, nothing, only 1970, or every year
  goneArtists: boolean; // /artists/{id}/releases answers 404
};
export const DEFAULTS: FakeOptions = { offline: false, latency: 0, rateLimit: 60, fail429: 0, fail500: 0, fail503: 0, fail504: 0, retryAfter: null, exactCountry: false, sortWorks: true, range: 'works', goneArtists: false };
/** Everything we could not verify about the real Discogs goes wrong at once. */
export const STRICT: Partial<FakeOptions> = { exactCountry: false, sortWorks: false, range: 'first' };
export type Hit = { kind: 'discogs' | 'musicbrainz' | 'image' | 'youtube'; url: string; status: number; at: number };
export type Fake = { port: number; url: string; env: Record<string, string>; options: FakeOptions; hits: Hit[]; reset(): void; close(): Promise<void> };

const thumbUrl = (r: Rec, px: number) => (r.art === 'none' ? '' : r.art === 'spacer' ? 'https://st.discogs.com/0123456789abcdef/images/spacer.gif' : `https://i.discogs.com/TESTsignature/rs:fit/g:sm/q:40/h:${px}/w:${px}/TEST-R-${r.seed}.png`);
const base = (r: Rec) => ({ id: r.id, master_id: r.master, master_url: r.master ? `https://api.discogs.com/masters/${r.master}` : null, resource_url: `https://api.discogs.com/releases/${r.id}` });
const asResult = (r: Rec) => ({
  ...base(r), type: 'release', title: `${r.artist} - ${r.title}`, country: r.country, ...(r.year ? { year: String(r.year) } : {}), genre: r.genres, style: r.styles, format: r.formats, label: r.label ? [r.label, 'TEST Pressing Plant'] : [], catno: r.catno, barcode: [],
  thumb: thumbUrl(r, 150), cover_image: thumbUrl(r, 600), uri: `/release/${r.id}-TEST`, ...(r.have === null ? {} : { community: { have: r.have, want: r.want } }), user_data: { in_wantlist: false, in_collection: false }, format_quantity: 1,
  formats: [{ name: r.formats[0], qty: '1', descriptions: r.formats.slice(1), ...(colorText(r) ? { text: colorText(r) } : {}) }],
});
const pad = (n: number) => `${Math.floor(n / 60)}:${String(n % 60).padStart(2, '0')}`;
/** 11 characters like a real id. They play nothing. */
const videoId = (id: number, i: number) => `TEST${Math.floor(mix(id, i, 90) * 36 ** 5).toString(36).padStart(5, '0')}${String(i).padStart(2, '0')}`;
function asRelease(r: Rec) {
  const single = r.title.includes(' / '), n = single ? 2 : 8, artist = { name: r.artist.replace(/\*$/, ''), anv: r.variation ? r.artist.replace(/\*$/, '') : '', join: '', role: '', tracks: '', id: r.artistId || 1000, resource_url: '' };
  const track = (i: number) => {
    const s = 95 + Math.floor(mix(r.id, i, 72) * 320);
    return { position: `${i < n / 2 ? 'A' : 'B'}${(i % (n / 2)) + 1}`, type_: 'track', title: single ? r.title.split(' / ')[i] : trackTitle(r, i), duration: mix(r.id, i, 73) < 0.2 ? '' : pad(s), ...(r.artist === 'Various' ? { artists: [{ ...artist, name: `TEST Band ${i} (3)` }] } : {}), ...(mix(r.id, i, 74) < 0.4 ? { extraartists: [{ name: 'TEST Arranger', anv: '', role: 'Arranged By', tracks: '' }] } : {}) };
  };
  const tracks: object[] = Array.from({ length: n }, (_, i) => track(i));
  if (!single && mix(r.id, 80) < 0.2) { tracks.unshift({ position: '', type_: 'heading', title: 'TEST Side One', duration: '' }); tracks.push({ position: 'B5', type_: 'index', title: 'TEST Suite', duration: '', sub_tracks: [{ position: 'B5a', type_: 'track', title: 'TEST Opening', duration: '1:10' }, { position: 'B5b', type_: 'track', title: 'TEST Closing', duration: '2:05' }] }); }
  const has = mix(r.id, 81), videos = has < 0.25 ? undefined : Array.from({ length: Math.min(n, 1 + Math.floor(has * 6)) }, (_, i) => {
    const t = track(i), [m, s] = t.duration ? t.duration.split(':').map(Number) : [3, 0];
    return { uri: `https://www.youtube.com/watch?v=${videoId(r.id, i)}`, title: i === 3 ? 'TEST something unrelated' : `${r.artist.replace(/ \(\d+\)$/, '')} - ${t.title}${mix(r.id, i, 82) < 0.5 ? ` (${r.year ?? 1970})` : ''}`, description: '', duration: m * 60 + s + 2, embed: true };
  });
  const color = colorText(r), pics = r.art !== 'ok' ? [] : Array.from({ length: 1 + Math.floor(mix(r.id, 83) * 4) }, (_, i) => ({ type: i ? 'secondary' : 'primary', uri: `https://i.discogs.com/TESTsignature/rs:fit/g:sm/q:90/h:600/w:600/TEST-R-${r.seed + i}.png`, resource_url: '', uri150: `https://i.discogs.com/TESTsignature/rs:fit/g:sm/q:40/h:150/w:150/TEST-R-${r.seed + i}.png`, width: 600, height: 600 }));
  return {
    ...base(r), status: 'Accepted', uri: `https://www.discogs.com/release/${r.id}-TEST`, title: r.title, artists: [artist], artists_sort: r.artist, country: r.country, year: r.year ?? 0, released: r.year ? `${r.year}-00-00` : '', genres: r.genres, styles: r.styles,
    labels: r.label ? [{ name: r.label, catno: r.catno, entity_type_name: 'Label', id: 5 }] : [], formats: [{ name: r.formats[0], qty: '1', descriptions: r.formats.slice(1), ...(color ? { text: color } : {}) }],
    tracklist: tracks, extraartists: mix(r.id, 84) < 0.7 ? [{ name: 'TEST Engineer (2)', anv: '', role: 'Engineer', tracks: '' }, { name: 'TEST Drummer', anv: 'T. Drummer', role: 'Drums', tracks: 'A1 to A3' }] : [], ...(pics.length ? { images: pics } : {}), ...(videos ? { videos } : {}),
    community: r.have === null ? undefined : { have: r.have, want: r.want, rating: { count: 3, average: 4.1 }, status: 'Accepted' }, notes: mix(r.id, 85) < 0.5 ? 'TEST notes. This record does not exist.' : undefined, thumb: thumbUrl(r, 150),
  };
}
const uuid = (artistId: number) => `7e570000-0000-4000-8000-${String(artistId).padStart(12, '0')}`;

export async function startFakeUpstream(port = 0, initial: Partial<FakeOptions> = {}): Promise<Fake> {
  const options: FakeOptions = { ...DEFAULTS, ...initial }, hits: Hit[] = [], pngs = new Map<string, Buffer>();
  let sent: number[] = [], lastMb = 0;

  async function answer(q: IncomingMessage, r: ServerResponse) {
    const u = new URL(q.url ?? '/', 'http://fake'), p = u.pathname, g = (k: string) => u.searchParams.get(k);
    const kind: Hit['kind'] = p.startsWith('/ws/2/') ? 'musicbrainz' : p === '/oembed' ? 'youtube' : p.startsWith('/img/') ? 'image' : 'discogs';
    const send = (status: number, body: unknown, headers: Record<string, string> = {}) => {
      hits.push({ kind, url: q.url ?? '', status, at: Date.now() });
      const raw = Buffer.isBuffer(body) || typeof body === 'string';
      r.writeHead(status, { 'content-type': 'application/json', ...headers }).end(raw ? body : JSON.stringify(body));
    };
    if (p === '/__stats') { const by: Record<string, number> = {}; for (const h of hits) by[`${h.kind} ${h.status}`] = (by[`${h.kind} ${h.status}`] ?? 0) + 1; r.writeHead(200, { 'content-type': 'application/json' }).end(JSON.stringify({ requests: by, options })); return; }
    if (p === '/__control') { let b = ''; for await (const c of q) b += c; Object.assign(options, JSON.parse(b || '{}')); r.writeHead(200, { 'content-type': 'application/json' }).end(JSON.stringify(options)); return; }
    if (options.offline) { q.socket.destroy(); return; }
    if (options.latency) await new Promise((x) => setTimeout(x, options.latency * (0.6 + Math.random() * 0.8)));
    const wait: Record<string, string> = options.retryAfter === null ? {} : { 'retry-after': String(options.retryAfter) };

    if (kind === 'youtube') {
      const id = /[?&]v=([\w-]{11})/.exec(g('url') ?? '')?.[1];
      return id && !id.startsWith('GONE') ? send(200, { title: `TEST video ${id}`, author_name: 'TEST', type: 'video' }) : send(404, 'Not Found', { 'content-type': 'text/plain' });
    }
    if (kind === 'image') {
      const m = /w:(\d+)\/TEST-R-(\d+)\.png$/.exec(p);
      if (p.includes('redirect-away')) return send(302, '', { location: 'https://example.com/x.png' });
      if (p.includes('html')) return send(200, '<html>', { 'content-type': 'text/html' });
      if (p.includes('huge')) return send(200, Buffer.alloc(13 * 1024 * 1024), { 'content-type': 'image/png' });
      if (!m) return send(404, '');
      const key = `${m[2]}:${m[1]}`, png = pngs.get(key) ?? sleeve(Number(m[2]), Math.min(600, Number(m[1])));
      if (pngs.size > 400) pngs.clear();
      pngs.set(key, png);
      return send(200, png, { 'content-type': 'image/png' });
    }
    if (kind === 'musicbrainz') {
      if (options.fail503 > 0) { options.fail503--; return send(503, { error: 'The MusicBrainz web server is currently busy. Please try again later.' }, wait); }
      if (options.fail504 > 0) { options.fail504--; return send(504, '<html><body><h1>504 Gateway Time-out</h1></body></html>', { 'content-type': 'text/html' }); }
      const now = Date.now(), gap = now - lastMb; lastMb = now;
      // Real pace only: a few milliseconds of jitter would trip a faster test.
      if (!process.env.WORLD_CRATE_TEST_MB_GAP && gap < 700) return send(503, { error: 'Your requests are exceeding the allowable rate limit.' }, { 'retry-after': '1' });
      const one = /^\/ws\/2\/artist\/7e570000-0000-4000-8000-(\d{12})$/.exec(p);
      if (one) {
        const a = artistById(Number(one[1]));
        if (!a) return send(404, { error: 'Not Found' });
        const link = (type: string, resource: string) => ({ type, ended: false, direction: 'forward', 'target-type': 'url', url: { id: uuid(9), resource } });
        return send(200, { id: uuid(a.id), name: a.localName ?? a.name, relations: [link('official homepage', 'https://example.com/'), ...(a.linked ? [link('discogs', `https://www.discogs.com/artist/${a.id}`)] : [])] });
      }
      const query = g('query') ?? '', iso = /country:([A-Z]{2})/.exec(query)?.[1] ?? '', tags = [...query.matchAll(/tag:"([^"]+)"/g)].map((m) => m[1]);
      const n = peopleCount(iso), offset = Number(g('offset') ?? 0), limit = Math.min(100, Number(g('limit') ?? 25));
      const all = Array.from({ length: n }, (_, k) => artistFor(iso, k)).filter((a) => !tags.length || a.tags.some((t) => tags.includes(t)));
      return send(200, { created: new Date().toISOString(), count: all.length, offset, artists: all.slice(offset, offset + limit).map((a, i) => ({
        id: uuid(a.id), score: 100 - i, name: a.localName ?? a.name.replace(/ \(\d\)$/, ''), 'sort-name': a.name, country: iso, tags: a.tags.map((name) => ({ count: 1, name })), ...(a.begin ? { 'life-span': { begin: String(a.begin), ended: null } } : {}),
        ...(a.localName ? { aliases: [{ name: a.name.replace(/ \(\d\)$/, ''), locale: 'en', primary: true }] } : {}),
      })) });
    }

    // ---- Discogs ----
    const now = Date.now(), auth = /^Discogs token=(.+)$/.exec(q.headers.authorization ?? '')?.[1];
    if (!auth || auth.startsWith('bad')) return send(401, { message: 'You must authenticate to access this resource.' });
    if (!q.headers['user-agent'] || /node|undici/i.test(q.headers['user-agent'])) return send(403, { message: 'A unique User-Agent is required.' });
    sent = sent.filter((t) => t > now - 60_000);
    const headers = () => ({ 'x-discogs-ratelimit': String(options.rateLimit), 'x-discogs-ratelimit-used': String(sent.length), 'x-discogs-ratelimit-remaining': String(Math.max(0, options.rateLimit - sent.length)) });
    if (options.fail429 > 0 || sent.length >= options.rateLimit) { if (options.fail429 > 0) options.fail429--; return send(429, { message: 'You are making requests too quickly.' }, { ...headers(), ...wait }); }
    sent.push(now);
    if (options.fail500 > 0) { options.fail500--; return send(500, '<html>Internal Server Error</html>', { ...headers(), 'content-type': 'text/html' }); }
    if (p === '/oauth/identity') return send(200, { id: 1, username: 'TESTUSER', resource_url: '', consumer_name: 'TEST' }, headers());
    const rel = /^\/releases\/(\d+)$/.exec(p), art = /^\/artists\/(\d+)$/.exec(p), discography = /^\/artists\/(\d+)\/releases$/.exec(p);
    if (rel) { const x = recordById(Number(rel[1])); return x ? send(200, asRelease(x), headers()) : send(404, { message: 'Release not found.' }, headers()); }
    if (art) { const a = artistById(Number(art[1])); return a ? send(200, { id: a.id, name: a.name, realname: '', namevariations: a.variations, urls: [], profile: 'TEST' }, headers()) : send(404, { message: 'Artist not found.' }, headers()); }
    if (discography) {
      const a = artistById(Number(discography[1]));
      if (!a || options.goneArtists) return send(404, { message: 'Artist not found.' }, headers());
      const main = mainRecordsOf(a).map((x, i) => (x.master && i % 2 ? { id: x.master, type: 'master', main_release: x.id, role: 'Main', artist: x.artist, title: x.title, year: x.year } : { id: x.id, type: 'release', role: 'Main', artist: x.artist, title: x.title, year: x.year }));
      const guest = recordsOf(a).filter((x) => x.artist === 'Various').map((x) => ({ id: x.id, type: 'release', role: 'TrackAppearance', artist: 'Various', title: x.title, year: x.year }));
      return send(200, { pagination: { page: 1, pages: 1, per_page: 100, items: main.length + guest.length, urls: {} }, releases: [...main, ...guest] }, headers());
    }
    if (p === '/database/search') {
      const perPage = Math.min(100, Math.max(1, Number(g('per_page') ?? 50))), page = Math.max(1, Number(g('page') ?? 1)), y = /^(\d{4})(?:-(\d{4}))?$/.exec(g('year') ?? '');
      if (page > 1 && (page - 1) * perPage >= 10_000) return send(404, { message: 'Pagination above 10000 is not allowed.' }, headers());
      const nothing = y?.[2] && options.range === 'empty', years: [number, number] | null = !y || (y[2] && options.range === 'ignored') ? null : [Number(y[1]), Number((options.range === 'first' ? null : y[2]) ?? y[1])];
      const { total, recs } = nothing ? { total: 0, recs: [] } : find({ country: g('country'), genre: g('genre'), style: g('style'), years, artist: g('artist'), sort: g('sort'), asc: g('sort_order') === 'asc' }, page, perPage, { exact: options.exactCountry, sort: options.sortWorks });
      if (page > 1 && page > Math.ceil(total / perPage)) return send(404, { message: `Page ${page} is outside of valid range.` }, headers());
      return send(200, { pagination: { page, pages: Math.max(1, Math.ceil(total / perPage)), per_page: perPage, items: total, urls: {} }, results: recs.map(asResult) }, headers());
    }
    return send(404, { message: 'The requested resource was not found.' }, headers());
  }

  const server = createServer((q, r) => { answer(q, r).catch((e: Error) => { console.error('[fake upstream]', e); if (!r.headersSent) r.writeHead(500); r.end(); }); });
  await new Promise<void>((ok, no) => { server.once('error', no); server.listen(port, '127.0.0.1', ok); });
  const at = (server.address() as AddressInfo).port, url = `http://127.0.0.1:${at}`;
  return {
    port: at, url, options, hits,
    env: { NODE_ENV: 'test', DISCOGS_TOKEN: 'TEST-token-not-real', WORLD_CRATE_DISCOGS_URL: url, WORLD_CRATE_MUSICBRAINZ_URL: url, WORLD_CRATE_IMAGES_URL: `${url}/img`, WORLD_CRATE_YOUTUBE_URL: url },
    reset() { Object.assign(options, DEFAULTS, initial); hits.length = 0; sent = []; lastMb = 0; },
    close: () => new Promise((ok) => { server.closeAllConnections(); server.close(() => ok()); }),
  };
}
