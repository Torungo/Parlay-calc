/**
 * An endless but deterministic pretend Discogs. Nothing is stored: a record id says which country, year, genre and style
 * it belongs to, and every other property follows from the id. So searches, sorting, pages and /releases/{id} always agree.
 * Country totals are the real ones from shared/countries/discogs-names.json. Everything else is made up and says TEST.
 */
import { readFileSync } from 'node:fs';
import { COUNTRIES } from '../../shared/countries';

const TOTALS = (JSON.parse(readFileSync(new URL('../../shared/countries/discogs-names.json', import.meta.url), 'utf8')) as { names: Record<string, number> }).names;
export const NAMES = Object.keys(TOTALS);
const YEAR0 = 1900, YEARS = 127, UNDATED = 126; // index 126 = no year
const STYLES: Record<string, string[]> = {
  Blues: ['Rhythm & Blues', 'Electric Blues', 'Delta Blues', 'Modern Electric Blues'], 'Brass & Military': ['Marches', 'Brass Band', 'Military'], "Children's": ['Story', 'Nursery Rhymes', 'Educational'],
  Classical: ['Romantic', 'Baroque', 'Opera', 'Modern'], Electronic: ['House', 'Techno', 'Ambient', 'Synth-pop', 'Disco'], 'Folk, World, & Country': ['Folk', 'African', 'Country', 'Highlife', 'Cumbia'],
  'Funk / Soul': ['Funk', 'Soul', 'Disco', 'Boogie', 'Gospel'], 'Hip Hop': ['Conscious', 'Boom Bap', 'Instrumental', 'Gangsta'], Jazz: ['Soul-Jazz', 'Fusion', 'Contemporary Jazz', 'Jazz-Funk', 'Big Band'],
  Latin: ['Salsa', 'Cumbia', 'Bolero', 'Guaguancó', 'Bossanova'], 'Non-Music': ['Spoken Word', 'Comedy', 'Field Recording'], Pop: ['Ballad', 'Vocal', 'Schlager', 'Europop', 'J-pop'],
  Reggae: ['Roots Reggae', 'Dub', 'Dancehall', 'Calypso'], Rock: ['Pop Rock', 'Psychedelic Rock', 'Prog Rock', 'Punk', 'Folk Rock'], 'Stage & Screen': ['Soundtrack', 'Score', 'Theme'],
};
const GENRE_WEIGHT: Record<string, number> = { Blues: 2, 'Brass & Military': 1, "Children's": 1, Classical: 5, Electronic: 16, 'Folk, World, & Country': 11, 'Funk / Soul': 6, 'Hip Hop': 5, Jazz: 6, Latin: 6, 'Non-Music': 2, Pop: 18, Reggae: 3, Rock: 20, 'Stage & Screen': 3 };
const GENRES = Object.keys(STYLES), CELLS: { genre: string; style: string }[] = GENRES.flatMap((genre) => STYLES[genre].map((style) => ({ genre, style })));
const DECADE_WEIGHT = [2, 3, 8, 8, 12, 45, 110, 190, 210, 170, 110, 80, 30];
/** Years a former state existed. A few of its records are dated outside them, as on the real site. Present countries (Palestine) have none. */
const STATE_YEARS: Record<string, [number, number]> = {};
for (const h of COUNTRIES.flatMap((c) => c.historical)) if (!COUNTRIES.some((c) => c.discogs.includes(h.name))) { const s = STATE_YEARS[h.name] ??= [h.from, h.to]; s[0] = Math.min(s[0], h.from); s[1] = Math.max(s[1], h.to); }
/** Real totals for the five test searches, from CONTRACT.md. */
const FIXED: { country: string; genre: string | null; style?: string; decade: number; total: number }[] = [
  { country: 'Panama', genre: 'Latin', decade: 1970, total: 1684 }, { country: 'Ethiopia', genre: 'Jazz', decade: 1970, total: 184 },
  { country: 'Japan', genre: 'Funk / Soul', style: 'Funk', decade: 1980, total: 3674 }, { country: 'Japan', genre: 'Funk / Soul', decade: 1980, total: 18164 }, { country: 'Brazil', genre: null, decade: 1960, total: 12989 },
];

export function mix(...ns: number[]): number { let h = 0x811c9dc5; for (const n of ns) { h = Math.imul(h ^ (n >>> 0), 0x01000193); h = Math.imul(h ^ Math.floor(n / 4294967296), 0x5bd1e995); h ^= h >>> 15; } h = Math.imul(h ^ (h >>> 13), 0xc2b2ae35); return ((h ^ (h >>> 16)) >>> 0) / 4294967296; }
const pick = <T>(a: readonly T[], x: number): T => a[Math.floor(x * a.length) % a.length];

/** Split `total` over weights in whole numbers that add up exactly. */
function apportion(total: number, w: number[]): number[] {
  const sum = w.reduce((a, b) => a + b, 0);
  if (!sum) return w.map(() => 0);
  const exact = w.map((x) => (x / sum) * total), out = exact.map(Math.floor);
  let left = total - out.reduce((a, b) => a + b, 0);
  for (const i of exact.map((x, j) => [x - out[j], j]).sort((a, b) => b[0] - a[0]).map((p) => p[1])) { if (left-- <= 0) break; out[i]++; }
  return out;
}
const tables = new Map<string, Int32Array>();
/** Records per (year, cell) for one Discogs country name. */
function table(country: string): Int32Array {
  let t = tables.get(country);
  if (t) return t;
  const ci = NAMES.indexOf(country), total = TOTALS[country], span = STATE_YEARS[country] ?? [YEAR0, 2100], w: number[] = [];
  for (let y = 0; y < YEARS; y++) for (let g = 0; g < CELLS.length; g++) {
    const year = YEAR0 + y, inside = y === UNDATED || (year >= span[0] && year <= span[1]);
    const mandate = country === 'Palestine' && year >= 1920 && year <= 1948 ? 14 : 1; // so that Israel's share of the name is not empty
    w.push(mandate * (inside ? 1 : 0.03) * ((y === UNDATED ? 40 : DECADE_WEIGHT[Math.floor(y / 10)] / 10) * GENRE_WEIGHT[CELLS[g].genre] * (0.25 + mix(ci, g) ** 2 * 3) * (0.7 + mix(ci, y, g) * 0.6)));
  }
  t = new Int32Array(w.length);
  let left = total;
  for (const f of FIXED.filter((x) => x.country === country)) {
    const at = w.flatMap((_, i) => { const y = YEAR0 + Math.floor(i / CELLS.length), c = CELLS[i % CELLS.length]; return Math.floor(i / CELLS.length) !== UNDATED && y >= f.decade && y <= f.decade + 9 && (!f.genre || c.genre === f.genre) && (!f.style || c.style === f.style) ? [i] : []; });
    const open = at.filter((i) => w[i] > 0), used = at.reduce((a, i) => a + t![i], 0), share = apportion(f.total - used, open.map((i) => w[i]));
    open.forEach((i, k) => { t![i] = share[k]; w[i] = 0; });
    left -= f.total - used;
  }
  apportion(left, w).forEach((n, i) => { if (n) t![i] += n; });
  tables.set(country, t);
  return t;
}

const PER_CELL = 100_000, ARTIST_BASE = 8e14;
const encode = (ci: number, cell: number, n: number) => (ci * YEARS * CELLS.length + cell) * PER_CELL + n + 1;
/** Falls as n rises, so every cell is already sorted by owners. Most records have only a few. */
const owners = (cellId: number, n: number, size: number) => { const x = (n + 0.5) / size; return Math.floor(Math.min(15_000, 30 * size ** 0.8) * (1 - x) ** 2 * Math.exp(-6 * x) + (1 - x) * 14 * mix(cellId, 3)); };

const A = ['Golden', 'Midnight', 'Paper', 'Silver', 'Distant', 'Electric', 'Quiet', 'Burning', 'Northern', 'Hidden', 'Velvet', 'Salt', 'Morning', 'Broken', 'Copper', 'Slow'], B = ['Harbor', 'Mirror', 'Letters', 'Avenue', 'Season', 'Garden', 'Signal', 'Rain', 'Market', 'Station', 'Orchid', 'Desert', 'Ceremony', 'Window', 'Parade', 'Tide'];
const BAND = ['Trio', 'Orchestra', 'and His Combo', 'Quartet', 'Sound System', 'Ensemble', 'Brothers', 'Sisters', 'Band', 'Group'], PERSON = ['Amara', 'Teo', 'Lucía', 'Ibrahim', 'Mireille', 'Kenji', 'Zoya', 'Paulo', 'Nadia', 'Olu', 'Björn', 'Selam'], LAST = ['Vale', 'Okoro', 'Marsh', 'Rivas', 'Tanaka', 'Bekele', 'Lund', 'Costa', 'Haddad', 'Novak', 'Quist', 'Ray'];
const LABEL = ['Pretend Records', 'Sample Sound', 'Placeholder Disques', 'Fictitious', 'Mock Tone', 'Specimen'];
const COLOR_TEXT = ['Red', 'Clear, 180g', 'Blue Marbled', 'White labels', 'Orange Translucent', 'Black/White Splatter', 'Gatefold'];

export type Rec = {
  id: number; country: string; year: number | null; genres: string[]; styles: string[]; artist: string; artistId: number; variation: boolean; title: string; label: string | null; catno: string;
  formats: string[]; have: number | null; want: number | null; master: number; art: 'ok' | 'spacer' | 'none'; seed: number;
};
export type Artist = { id: number; name: string; variations: string[]; home: string };

function fromCell(ci: number, cell: number, n: number, size: number): Rec {
  const id = encode(ci, cell, n), r = (k: number) => mix(id, k), y = Math.floor(cell / CELLS.length), { genre, style } = CELLS[cell % CELLS.length];
  const have = owners(Math.floor((id - 1) / PER_CELL), n, size);
  return finish(id, NAMES[ci], y === UNDATED ? null : YEAR0 + y, genre, style, r, have, r(3) < 0.6 ? `TEST ${pick(PERSON, r(4))} ${pick(LAST, r(5))}` : `TEST ${pick(A, r(4))} ${pick(B, r(5))} ${pick(BAND, r(6))}`, 0);
}
function finish(id: number, country: string, year: number | null, genre: string, style: string, r: (k: number) => number, have: number, artist: string, artistId: number): Rec {
  const numbered = r(7) < 0.12 ? `${artist} (${2 + Math.floor(r(8) * 5)})` : artist, various = artistId === 0 && r(9) < 0.05;
  const single = r(10) < 0.3, art = r(11) < 0.05 ? 'none' as const : r(11) < 0.1 ? 'spacer' as const : 'ok' as const, seed = Math.floor(r(12) * 2 ** 31);
  // One genre and one style each, so totals always agree with the search.
  const silent = r(25) < 0.04; // Discogs sent no owner counts
  return {
    id, country, year, genres: [genre], styles: [style], artist: artistId ? artist : various ? 'Various' : numbered, artistId, variation: false,
    title: single ? `TEST ${pick(A, r(13))} ${pick(B, r(14))} / ${pick(A, r(15))} ${pick(B, r(16))}` : `TEST ${pick(A, r(13))} ${pick(B, r(14))}`,
    label: r(17) < 0.04 ? null : pick(LABEL, r(18)), catno: r(19) < 0.08 ? 'none' : `TST-${1000 + Math.floor(r(20) * 9000)}`,
    formats: single ? ['Vinyl', '7"', '45 RPM', 'Single'] : (year ?? 0) >= 1990 && r(21) < 0.5 ? ['CD', 'Album'] : ['Vinyl', 'LP', 'Album', 'Stereo'],
    have: silent ? null : have, want: silent ? null : Math.floor(have * r(22) * 1.6 + r(23) * 9), master: r(24) < 0.3 ? 0 : Math.floor(id / 3) + 7, art, seed,
  };
}

// ---------- Artists ----------
const ISO = COUNTRIES.map((c) => c.id), PEOPLE: Record<string, number> = { PA: 360, ET: 357, XK: 150, TV: 2, FM: 5 };
export const peopleCount = (iso: string): number => PEOPLE[iso] ?? 20 + Math.floor(mix(ISO.indexOf(iso), 77) * 900);
const LOCAL: Record<string, string> = { ET: 'ሙከራ', JP: 'テスト', RU: 'Тест', GR: 'Δοκιμή', TH: 'ทดสอบ', EG: 'اختبار' };
export function artistFor(iso: string, k: number): Artist & { localName: string | null; linked: boolean; tags: string[]; begin: number | null } {
  const ci = ISO.indexOf(iso), r = (n: number) => mix(ci, k, n + 500), home = COUNTRIES[ci].discogs[0] ?? 'Unknown';
  const latin = r(0) < 0.55 ? `TEST ${pick(PERSON, r(1))} ${pick(LAST, r(2))} ${iso}${k}` : `TEST ${pick(A, r(1))} ${pick(BAND, r(2))} ${iso}${k}`;
  const genre = pick(GENRES, r(3));
  return { id: (ci + 1) * 100_000 + k, name: r(4) < 0.2 ? `${latin} (2)` : latin, variations: [`${latin.split(' ').slice(0, 2).join(' ')} ${iso}${k}`], home, localName: LOCAL[iso] && r(5) < 0.6 ? `${LOCAL[iso]} ${k}` : null, linked: r(6) < 0.8, tags: r(7) < 0.5 ? [genre.toLowerCase().split(/[ ,/]/)[0], pick(STYLES[genre], r(8)).toLowerCase()] : [], begin: r(9) < 0.5 ? 1920 + Math.floor(r(10) * 85) : null };
}
export const artistById = (id: number) => { const ci = Math.floor(id / 100_000) - 1, k = id % 100_000; return ISO[ci] && k < peopleCount(ISO[ci]) ? artistFor(ISO[ci], k) : null; };
/**
 * A few records each, mostly at home, some abroad. Four of them are traps by other people: a namesake with another number (2),
 * a compilation (4), a longer band name that starts with this one (6), and somebody whose name was varied to the same text (7).
 */
const TRAPS = [2, 4, 6, 7];
export const mainRecordsOf = (a: Artist): Rec[] => recordsOf(a).filter((r) => !TRAPS.includes((r.id - ARTIST_BASE - 1) % 100));
export function recordsOf(a: Artist): Rec[] {
  const n = Math.floor(mix(a.id, 1) * 14), out: Rec[] = [];
  for (let k = 0; k < n; k++) {
    const id = ARTIST_BASE + a.id * 100 + k + 1, r = (x: number) => mix(a.id, k, x), genre = r(40) < 0.75 ? pick(GENRES, mix(ISO.indexOf(ISO[Math.floor(a.id / 100_000) - 1]), a.id % 100_000, 503)) : pick(GENRES, r(41));
    const rec = finish(id, r(42) < 0.6 ? a.home : pick(NAMES.slice(0, 40), r(43)), 1955 + Math.floor(r(44) * 55), genre, pick(STYLES[genre], r(45)), r, Math.floor(r(46) ** 4 * 900), a.name, a.id);
    if (k === 2) rec.artist = `${a.name.replace(/ \(\d\)$/, '')} (9)`; // somebody else with the same name
    else if (k === 3) { rec.artist = `${a.variations[0]}*`; rec.variation = true; }
    else if (k === 4) rec.artist = `Various`;
    else if (k === 5) rec.artist = `${a.name}, TEST Guest & Friends`;
    else if (k === 6) rec.artist = `${a.name}, Wind & Fire`;
    else if (k === 7) rec.artist = `${a.variations[0]}*`;
    if (TRAPS.includes(k) && rec.master) rec.master = id + 1e14; // never the same work as a real one
    out.push(rec);
  }
  return out;
}
export function recordById(id: number): Rec | null {
  if (id > ARTIST_BASE) { const a = artistById(Math.floor((id - ARTIST_BASE - 1) / 100)); return (a && recordsOf(a).find((r) => r.id === id)) ?? null; }
  const n = (id - 1) % PER_CELL, rest = Math.floor((id - 1) / PER_CELL), per = YEARS * CELLS.length, ci = Math.floor(rest / per), cell = rest % per;
  if (!NAMES[ci] || id < 1) return null;
  const size = table(NAMES[ci])[cell];
  return n < size ? fromCell(ci, cell, n, size) : null;
}

// ---------- Search ----------
export type Want = { country: string | null; genre: string | null; style: string | null; years: [number, number] | null; artist: string | null; sort: string | null; asc: boolean };
/** "Guinea" also finds Equatorial Guinea, Guinea-Bissau and Papua New Guinea. Regions joined by "&" are left alone, so the known totals stay right. */
export function countryNames(country: string | null, exact: boolean): string[] {
  if (country === null) return NAMES.slice(0, 40);
  if (exact) return NAMES.filter((n) => n === country);
  const want = country.toLowerCase().split(/[^\p{L}]+/u).filter(Boolean);
  return NAMES.filter((n) => n === country || (!/&|Europe|\bAmerica\b/.test(n) && want.every((w) => n.toLowerCase().split(/[^\p{L}]+/u).includes(w))));
}
type Block = { ci: number; cell: number; size: number };
const plans = new Map<string, { blocks: Block[]; ends: number[]; total: number }>();
function plan(w: Want, exact: boolean) {
  const key = JSON.stringify([w.country, w.genre, w.style, w.years, exact]);
  let p = plans.get(key);
  if (p) return p;
  const blocks: Block[] = [];
  for (const name of countryNames(w.country, exact)) {
    const t = table(name), ci = NAMES.indexOf(name);
    for (let cell = 0; cell < t.length; cell++) {
      if (!t[cell]) continue;
      const y = Math.floor(cell / CELLS.length), c = CELLS[cell % CELLS.length];
      if (w.years && (y === UNDATED || YEAR0 + y < w.years[0] || YEAR0 + y > w.years[1])) continue;
      if ((w.genre && c.genre !== w.genre) || (w.style && c.style !== w.style)) continue;
      blocks.push({ ci, cell, size: t[cell] });
    }
  }
  let total = 0;
  const ends = blocks.map((b) => (total += b.size));
  if (plans.size > 400) plans.clear();
  plans.set(key, p = { blocks, ends, total });
  return p;
}
const orders = new Map<string, Rec[]>();
/** The first 10,000 by owners, by merging blocks that are each already sorted. */
function byOwners(p: ReturnType<typeof plan>, key: string, asc: boolean): Rec[] {
  let out = orders.get(key);
  if (out) return out;
  const nth = (b: Block, i: number) => fromCell(b.ci, b.cell, asc ? b.size - 1 - i : i, b.size);
  const heap = p.blocks.map((b) => ({ b, i: 0, rec: nth(b, 0) })), owned = (h: (typeof heap)[0]) => h.rec.have ?? 0, less = (x: (typeof heap)[0], y: (typeof heap)[0]) => (asc ? owned(x) < owned(y) : owned(x) > owned(y));
  const sink = (i: number) => { for (;;) { let m = i; for (const c of [2 * i + 1, 2 * i + 2]) if (c < heap.length && less(heap[c], heap[m])) m = c; if (m === i) return; [heap[i], heap[m]] = [heap[m], heap[i]]; i = m; } };
  for (let i = heap.length >> 1; i >= 0; i--) sink(i);
  out = [];
  while (heap.length && out.length < 10_000) {
    const top = heap[0];
    out.push(top.rec);
    if (++top.i < top.b.size) top.rec = nth(top.b, top.i);
    else { const last = heap.pop()!; if (heap.length) heap[0] = last; }
    sink(0);
  }
  if (orders.size > 30) orders.clear();
  orders.set(key, out);
  return out;
}
const gcd = (a: number, b: number): number => (b ? gcd(b, a % b) : a);
export function find(w: Want, page: number, perPage: number, o: { exact: boolean; sort: boolean }): { total: number; recs: Rec[] } {
  const from = (page - 1) * perPage;
  if (w.artist !== null) {
    const bare = w.artist.toLowerCase(), m = /([A-Z]{2})(\d+)$/.exec(w.artist), a = m && ISO.includes(m[1]) && Number(m[2]) < peopleCount(m[1]) ? artistFor(m[1], Number(m[2])) : null;
    let recs = a && [a.name, ...a.variations].some((n) => n.toLowerCase().replace(/ \(\d+\)$/, '') === bare) ? recordsOf(a) : [];
    recs = recs.filter((r) => (!w.country || r.country === w.country) && (!w.genre || r.genres.includes(w.genre)) && (!w.style || r.styles.includes(w.style)) && (!w.years || (r.year !== null && r.year >= w.years[0] && r.year <= w.years[1])));
    return { total: recs.length, recs: recs.slice(from, from + perPage) };
  }
  const p = plan(w, o.exact), count = Math.max(0, Math.min(perPage, p.total - from, 10_000 - from));
  if (w.sort === 'have' && o.sort) return { total: p.total, recs: byOwners(p, `${JSON.stringify([w.country, w.genre, w.style, w.years, o.exact])}${w.asc}`, w.asc).slice(from, from + count) };
  // Any other order: walk the results in fixed big steps, so neighbours on a page have nothing in common.
  let step = Math.max(1, Math.floor(p.total * 0.618) + (w.sort?.length ?? 0) + (w.asc ? 1 : 0));
  while (p.total > 1 && gcd(step, p.total) !== 1) step++;
  const recs = Array.from({ length: count }, (_, i) => {
    const at = Number((BigInt(from + i) * BigInt(step)) % BigInt(p.total));
    let lo = 0, hi = p.ends.length - 1;
    while (lo < hi) { const m = (lo + hi) >> 1; if (p.ends[m] <= at) lo = m + 1; else hi = m; }
    const b = p.blocks[lo];
    return fromCell(b.ci, b.cell, at - (p.ends[lo] - b.size), b.size);
  });
  return { total: p.total, recs };
}
export const colorText = (r: Rec): string | undefined => (mix(r.id, 60) < 0.25 ? pick(COLOR_TEXT, mix(r.id, 61)) : undefined);
export const trackTitle = (r: Rec, i: number): string => `TEST ${pick(A, mix(r.id, i, 70))} ${pick(B, mix(r.id, i, 71))}${i === 6 ? ' (Instrumental)' : ''}`;
