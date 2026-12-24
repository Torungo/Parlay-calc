/**
 * The second half of the job: from the candidates (see main.go) to the files of the site.
 *
 *   npx tsx tools/collection/select.ts <folder with candidates> <public/records> "Discogs data, 1 December 2026"
 *
 * Small countries choose first, so a song that came out in Panama and in Colombia stays in Panama. Within a country the best ones are taken,
 * but every record of the same genre and decade makes the next one a little less welcome, and so does every record of the same artist.
 * No song gets in twice, anywhere.
 */
import { readFileSync, mkdirSync, rmSync, writeFileSync } from 'node:fs';
import { join } from 'node:path';
import { byId, COUNTRIES, countryForDiscogsName } from '../../shared/countries';
import { cell, COLUMNS, writeCountry, type CollectionIndex, type TracksFile } from '../../shared/format';
import { decadeOf, DECADES, GENRES, type CountryId, type Rec } from '../../shared/types';
import { Songs } from './songs';

type Row = { id: number; m?: number; a: string; as: string[]; t: string; y?: number; c: string; g: number; s?: string[]; l?: string; n?: string; k?: string; d?: string[]; v?: [string, string][]; tr?: string[]; vs: number; ly?: number; h?: string; hn: [number, number]; w: number };
type List = { countries: { country: string; file: string; candidates: number; own: number[] }[]; releases: number; vinyl: Record<string, number> };

/** Labels tell where a record from a state that is gone was made. All of these had one seat, in the capital of a republic or a town in it. */
const SEATS: Record<string, [RegExp, CountryId][]> = {
  Yugoslavia: [[/^(jugoton|suzy)\b/i, 'HR'], [/^(pgp|rtb|jugodisk|beograd disk|diskos|studio b)\b/i, 'RS'], [/^(zkp|rtv ljubljana|rtvl|helidon|založba obzorja|fv založba|škuc|skuc|mladinska knjiga)\b/i, 'SI'], [/^(diskoton|sarajevo disk)\b/i, 'BA'], [/^(mrt|rtv skopje|makedonska)\b/i, 'MK']],
  Czechoslovakia: [[/^opus\b/i, 'SK'], [/^(supraphon|panton)\b/i, 'CZ']],
};
/** Discogs' names that nobody says. */
const SPOKEN: Record<string, string> = { USSR: 'Soviet Union', 'German Democratic Republic (GDR)': 'East Germany', 'Czech And Slovak Federative Republic': 'Czechoslovakia', 'Korea (pre-1945)': 'Korea' };

export function placeOf(r: Pick<Row, 'c' | 'y' | 'l'>): { country: CountryId; place: string | null } | null {
  const seat = SEATS[r.c]?.find(([re]) => re.test(r.l ?? ''))?.[1], country = seat ?? countryForDiscogsName(r.c, r.y ?? null);
  if (!country || !byId[country]) return null;
  return { country, place: byId[country].discogs[0] === r.c ? null : SPOKEN[r.c] ?? r.c };
}
/** Two states at the same time, now one country. Each gets its share, or the larger one fills the crate. */
const BESIDE = 'German Democratic Republic (GDR)';

/** Speeches and marches of the Nazis, and the bands that miss them. The catalog has them, because it has everything. */
const NAZI = /\b(adolf hitler|jose(ph|f) goebbels|hermann göring|heinrich himmler|horst[- ]wessel|waffen[- ]ss|leibstandarte|nsdap|reichsparteitag|white power)\b/i, BANDS = /^(skrewdriver|landser|störkraft|endstufe|brutal attack|no remorse|rahowa|kraftschlag|stahlgewitter|noie werte)$/i;
/** Titles that are only there to insult. What Black artists call their own songs is theirs. */
const SLUR = /\b(darkies|darkey|coons?|pickaninn\w*|sambo)\b|\bnigger/i, THEIRS = new Set('US JM BB TT PR GY BS BM BZ GD LC VC DM AG KN NG GH ZA'.split(' '));
export const unwanted = (r: Row, country: CountryId): boolean => NAZI.test(`${r.a} ${r.t}`) || BANDS.test(r.a) || (r.l === 'Rock-O-Rama Records' && (r.y ?? 9999) > 1983) || (!THEIRS.has(country) && SLUR.test(`${r.a} ${r.t}`));

const share = (s: string): number => { const l = s.match(/\p{L}/gu)?.length ?? 0; return l ? (s.match(/\p{Script=Latin}/gu)?.length ?? 0) / l : 0; };
/** "رق الحبيب = Raqa Lhabib" is one name in two alphabets, and only one of them fits the big letters. Each side of a single for itself. */
export const readable = (s: string): string => s.split(/ \/ /).map((side) => { const all = side.split(/ = /); return all.find((x) => share(x) >= 0.5) ?? all[0]; }).join(' / ');
/** Not more than this many letters, cut between two words. */
const cut = (s: string, most: number): string => { if (s.length <= most) return s; const t = s.slice(0, most), at = Math.max(t.lastIndexOf(' '), t.lastIndexOf('/')); return `${(at > most * 0.6 ? t.slice(0, at) : t).replace(/[\s,/(\[-]+$/, '')}…`; };
/** Everybody who played on a session does not fit on a sleeve. `by`: the name to look for, when there are more. */
export function named(r: Pick<Row, 'a' | 'as'>): { artist: string; by: string | null } {
  if (r.as.length < 3) return { artist: cut(r.a, 90), by: null };
  const [a, b] = r.as.map((n) => n.trim()); if (r.a.length <= 48) return { artist: r.a, by: a };
  return { artist: `${cut(a.length + b.length < 34 && a !== b ? `${a}, ${b}` : a, 60)} and others`, by: a };
}
/** How many records a country gets. It grows with what there is, but slowly: half a million American records do not make a crate a hundred times better. */
export const target = (own: number): number => Math.round(Math.min(own, Math.max(60, Math.min(2400, 60 * own ** 0.36))));
const single = (r: Row): boolean => r.k === '7"' || r.k === '78' || !!r.d?.some((d) => /^(single|maxi-single|45 rpm)$/i.test(d));

/** Which color a country glows in: what it has more of than the world, two parts to one. In OKLab, so the mixture stays clean. */
export function character(own: number[], world: number[]): number | null {
  const sum = own.slice(0, 15).reduce((a, b) => a + b, 0), all = world.slice(0, 15).reduce((a, b) => a + b, 0); if (!sum) return null;
  const known = GENRES.map((g, i) => { const here = (own[i] + 2 * world[i] / all) / (sum + 2), there = (world[i] + 1) / (all + 15); return { g, v: here * Math.log(here / there) }; }).filter((x) => x.g.name !== 'Non-Music' && x.g.name !== "Children's").sort((a, b) => b.v - a.v);
  const [a, b] = known, k = b.v > 0 ? 1 / 3 * Math.min(1, b.v / a.v) : 0;
  return mix(a.g.hue, b.g.hue, k);
}
const lin = (c: number): number => (c <= 0.04045 ? c / 12.92 : ((c + 0.055) / 1.055) ** 2.4), gam = (c: number): number => (c <= 0.0031308 ? c * 12.92 : 1.055 * c ** (1 / 2.4) - 0.055);
function mix(a: number, b: number, k: number): number {
  const lab = (h: number) => { const [r, g, bl] = [16, 8, 0].map((s) => lin((h >> s & 255) / 255)), l = Math.cbrt(0.4122214708 * r + 0.5363325363 * g + 0.0514459929 * bl), m = Math.cbrt(0.2119034982 * r + 0.6806995451 * g + 0.1073969566 * bl), s = Math.cbrt(0.0883024619 * r + 0.2817188376 * g + 0.6299787005 * bl); return [0.2104542553 * l + 0.793617785 * m - 0.0040720468 * s, 1.9779984951 * l - 2.428592205 * m + 0.4505937099 * s, 0.0259040371 * l + 0.7827717662 * m - 0.808675766 * s]; };
  const x = lab(a), y = lab(b), [L, A, B] = x.map((v, i) => v + (y[i] - v) * k), l = (L + 0.3963377774 * A + 0.2158037573 * B) ** 3, m = (L - 0.1055613458 * A - 0.0638541728 * B) ** 3, s = (L - 0.0894841775 * A - 1.291485548 * B) ** 3;
  return [4.0767416621 * l - 3.3077115913 * m + 0.2309699292 * s, -1.2684380046 * l + 2.6097574011 * m - 0.3413193965 * s, -0.0041960863 * l - 0.7034186147 * m + 1.707614701 * s].reduce((n, v) => n << 8 | Math.round(Math.min(1, Math.max(0, gam(Math.max(0, v)))) * 255), 0);
}

/** Picks from one country. Gives them back with the best first, mixed so that every few records there is something else. */
export function choose(rows: Row[], size: number, songs: Songs): { chosen: Row[]; repeats: number } {
  const D = (r: Row): number => { const d = decadeOf(r.y ?? null); return d === null ? DECADES.length : DECADES.indexOf(d as never); };
  // A record stands in the pile of its rarest genre and its decade.
  const often = GENRES.map((_, g) => rows.reduce((n, r) => n + (r.g >> g & 1), 0)), piles = new Map<number, Row[]>();
  for (const r of [...rows].sort((a, b) => b.w - a.w || a.id - b.id)) { let g = -1; for (let i = 0; i < 15; i++) if (r.g >> i & 1 && (g < 0 || often[i] < often[g])) g = i; const k = g * 8 + D(r), p = piles.get(k); if (p) p.push(r); else piles.set(k, [r]); }
  const at = new Map([...piles.keys()].map((k) => [k, 0])), taken = new Map<number, number>(), by = new Map<string, number>(), chosen: Row[] = []; let repeats = 0, bare = 0;
  const most = Math.max(4, Math.ceil(size * 0.006)), seen = rows.filter((r) => r.v?.length).length, bareMost = Math.max(60, Math.round(Math.min(seen, size) * 0.35)); // records without a picture are welcome, but not a crate full of them
  while (chosen.length < size) {
    let best = -Infinity, key = -1;
    for (const [k, p] of piles) {
      const i = at.get(k)!; if (i >= p.length) continue;
      const v = p[i].w - 0.62 * Math.log2(1 + (taken.get(k) ?? 0) / Math.max(1, size / 240)) - 0.35 * (by.get(p[i].a) ?? 0); if (v > best) { best = v; key = k; }
    }
    if (key < 0) break;
    const r = piles.get(key)![at.get(key)!]; at.set(key, at.get(key)! + 1);
    if ((by.get(r.a) ?? 0) >= most || (!r.v?.length && bare >= bareMost)) continue;
    if (!songs.take({ id: r.id, title: r.t, artist: r.a, artists: r.as, master: r.m, single: single(r), tracks: r.tr?.map((t) => t.split('|')[1]) })) { repeats++; continue; }
    if (!r.v?.length) bare++;
    chosen.push(r); taken.set(key, (taken.get(key) ?? 0) + 1); by.set(r.a, (by.get(r.a) ?? 0) + 1);
  }
  return { chosen, repeats };
}
export const toRec = (r: Row, country: CountryId, place: string | null): Rec => ({
  id: r.id, ...named(r), title: cut(readable(r.t), 110), year: r.y ?? null, country, place, genres: r.g, label: r.l || null, catno: r.n || null, kind: r.k || null, video: r.v?.[0]?.[0] ?? null, spare: r.v?.[1]?.[0] ?? null, crop: null, tones: null,
});

function main([from, to, source]: string[]): void {
  const list = JSON.parse(readFileSync(join(from, 'candidates.json'), 'utf8')) as List, rows = new Map<CountryId, { r: Row; place: string | null }[]>(), own = new Map<CountryId, number[]>(), world = new Array<number>(16).fill(0), lost: Record<string, number> = {}; let left = 0;
  for (const f of list.countries) {
    const lines = readFileSync(join(from, f.file), 'utf8').split('\n').filter(Boolean).map((l) => JSON.parse(l) as Row), share = new Map<CountryId, number>();
    for (const r of lines) { const p = placeOf(r); if (!p) { lost[r.c] = (lost[r.c] ?? 0) + 1; continue; } if (unwanted(r, p.country)) { left++; continue; } share.set(p.country, (share.get(p.country) ?? 0) + 1); const l = rows.get(p.country); if (l) l.push({ r, place: p.place }); else rows.set(p.country, [{ r, place: p.place }]); }
    f.own.forEach((n, i) => { world[i] += n; });
    for (const [id, n] of share) { const o = own.get(id) ?? new Array<number>(16).fill(0); f.own.forEach((x, i) => { o[i] += x * n / lines.length; }); own.set(id, o); }
  }
  rmSync(to, { recursive: true, force: true }); mkdirSync(to, { recursive: true });
  const songs = new Songs(), index: CollectionIndex = { source, made: new Date().toISOString().slice(0, 10), countries: {} }, report: Record<string, unknown>[] = []; let bytes = 0;
  const write = (name: string, v: unknown) => { const s = JSON.stringify(v); bytes += s.length; writeFileSync(join(to, name), s); };
  for (const [id, l] of [...rows].sort((a, b) => a[1].length - b[1].length)) {
    const o = own.get(id)!, size = target(o[15]), all = l.map((x) => x.r), beside = all.filter((r) => r.c === BESIDE);
    let { chosen, repeats } = beside.length ? { chosen: [] as Row[], repeats: 0 } : choose(all, size, songs);
    if (beside.length) { // both in turn, so that the best of both come first
      const main = all.filter((r) => r.c !== BESIDE), a = target(beside.length), b = target(o[15] - beside.length), x = choose(beside, Math.round((size * a) / (a + b)), songs), y = choose(main, Math.round((size * b) / (a + b)), songs), at = (k: { chosen: Row[] }) => k.chosen.map((r, i) => [(i + 0.5) / k.chosen.length, r] as const);
      chosen = [...at(x), ...at(y)].sort((p, q) => p[0] - q[0]).map((p) => p[1]); repeats = x.repeats + y.repeats;
    }
    const places = new Map(l.map((x) => [x.r.id, x.place])), recs = chosen.map((r) => toRec(r, id, places.get(r.id) ?? null));
    if (!recs.length) continue;
    const cells = new Array<number>(COLUMNS * (GENRES.length + 1)).fill(0);
    for (const r of recs) for (const g of [null, ...GENRES.map((_, i) => i).filter((i) => r.genres >> i & 1)]) { cells[cell(g, null)]++; const d = decadeOf(r.year); if (d !== null) cells[cell(g, d)]++; }
    index.countries[id] = { cells, hue: character(o, world) };
    write(`${id}.json`, writeCountry(recs)); write(`${id}.tracks.json`, Object.fromEntries(chosen.filter((r) => r.tr?.length).map((r) => [r.id, r.tr!.map((t) => { const [at, name, time] = t.split('|'); return `${at}|${cut(readable(name), 120)}|${time}`; })])) satisfies TracksFile);
    report.push({ id, name: byId[id].name, made: Math.round(o[15]), candidates: l.length, chosen: recs.length, repeats, withPicture: recs.filter((r) => r.video).length, first: recs.slice(0, 12).map((r) => `${r.artist} – ${r.title} (${r.place ?? byId[id].name}, ${r.year ?? '?'}, ${r.label ?? '?'})`) });
  }
  write('index.json', index);
  const n = report.reduce((a, r) => a + (r.chosen as number), 0);
  writeFileSync(join(from, 'report.json'), JSON.stringify({ source, records: n, countries: report.length, none: COUNTRIES.filter((c) => !index.countries[c.id]).map((c) => c.name), megabytes: Math.round(bytes / 1e5) / 10, unwanted: left, notOnTheMap: Object.fromEntries(Object.entries(lost).sort((a, b) => b[1] - a[1]).slice(0, 40)), list: report.reverse() }, null, 1));
  console.log(`${n} records from ${report.length} countries, ${(bytes / 1e6).toFixed(1)} MB`);
}
if (process.argv[1]?.endsWith('select.ts')) main(process.argv.slice(2));
