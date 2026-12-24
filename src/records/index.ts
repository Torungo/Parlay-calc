/**
 * The collection. It is part of the site: small files of real records, one per country, loaded when I go there. No key, no service, no waiting line.
 */
import { byId, COUNTRIES } from '@shared/countries';
import { cell, type CollectionIndex, type CountryFile, readCountry, readTracks, type TracksFile } from '@shared/format';
import { decadeOf, DECADES, type CountryId, type Filters, GENRES, type Rec, type Track } from '@shared/types';

/** Records in one crate. */
export const DECK = 60;
const BASE = import.meta.env.VITE_RECORDS ?? './records/'; // the stand-in for development lives elsewhere
let index: CollectionIndex | null = null;
const files = new Map<CountryId, Promise<Rec[]>>(), tracks = new Map<CountryId, Promise<TracksFile>>();
/** What I was already dealt since I opened the page. */
const dealt = new Set<number>();

const get = async <T>(name: string): Promise<T> => {
  const r = await fetch(BASE + name);
  if (!r.ok) throw new Error(`${name}: ${r.status}`);
  return await r.json() as T;
};
export async function loadIndex(): Promise<CollectionIndex> { return (index ??= await get<CollectionIndex>('index.json')); }
export const source = (): { source: string; made: string } | null => index && { source: index.source, made: index.made };

/** How many records a country has under these filters. */
export const count = (id: CountryId, f: Filters): number => index?.countries[id]?.cells[cell(f.genre, f.decade)] ?? 0;
export const total = (f: Filters): number => COUNTRIES.reduce((n, c) => n + count(c.id, f), 0);
/** How brightly each country glows, 0..1, in the order of COUNTRIES. 0 only when there is nothing. Counted in ratios, so small places show too. */
export function levels(f: Filters): Float32Array {
  const n = COUNTRIES.map((c) => count(c.id, f)), top = Math.log1p(Math.max(1, ...n));
  return Float32Array.from(n, (x) => (x ? 0.16 + 0.84 * (Math.log1p(x) / top) ** 1.25 : 0));
}
/** The color a country glows in: that of the music it is known for more than others, or of the genre I asked for. 0xRRGGBB. */
export const hue = (id: CountryId, f?: Filters): number | null => (f && f.genre !== null ? GENRES[f.genre].hue : index?.countries[id]?.hue ?? null);

const all = (id: CountryId): Promise<Rec[]> => {
  let p = files.get(id);
  if (!p) { p = count(id, { genre: null, decade: null }) ? get<CountryFile>(`${id}.json`).then((f) => readCountry(id, f)) : Promise.resolve([]); files.set(id, p); p.catch(() => files.delete(id)); }
  return p;
};
/** Starts loading a country before I click it. */
export const prefetch = (id: CountryId): void => { void all(id).catch(() => {}); };
export const matches = (r: Rec, f: Filters): boolean => (f.genre === null || (r.genres >> f.genre & 1) === 1) && (f.decade === null || decadeOf(r.year) === f.decade);

/**
 * The next crate from a country: records I have not been dealt yet, in a new order each time, the good ones more often near the front.
 * When none are left it starts over. `left` is how many are still waiting after this crate.
 */
export async function deal(id: CountryId, f: Filters, size = DECK, random: () => number = Math.random): Promise<{ deck: Rec[]; left: number }> {
  const pool = (await all(id)).filter((r) => matches(r, f));
  let fresh = pool.filter((r) => !dealt.has(r.id));
  if (!fresh.length) { for (const r of pool) dealt.delete(r.id); fresh = pool; }
  // The files have the best records first. A place further back lowers the chance, but never to nothing.
  const deck = fresh.map((rec, i) => ({ rec, key: random() ** (1 + (i / fresh.length) * 3) })).sort((a, b) => b.key - a.key).slice(0, size).map((x) => x.rec);
  for (const r of deck) dealt.add(r.id);
  return { deck, left: fresh.length - deck.length };
}
/** One record by its number, for a link to it. */
export const find = async (id: CountryId, record: number): Promise<Rec | null> => (await all(id)).find((r) => r.id === record) ?? null;
/** A country to be surprised by. Size counts, but only a little, so small places get their turn. */
export function anywhere(f: Filters, not: CountryId | null = null, random: () => number = Math.random): CountryId | null {
  const odds = COUNTRIES.map((c) => [c.id, c.id === not ? 0 : Math.min(count(c.id, f), 300) ** 0.4] as const), sum = odds.reduce((n, [, w]) => n + w, 0);
  let at = random() * sum;
  for (const [id, w] of odds) if (w && (at -= w) <= 0) return id;
  return null;
}
/** Ways out of a small or empty crate, the closest first. Only ones that lead somewhere. */
export type Way = { id: string; label: string; filters: Filters; country: CountryId; count: number };
export function ways(id: CountryId, f: Filters): Way[] {
  const here = count(id, f), out: Way[] = [], add = (key: string, label: string, filters: Filters, country = id) => { const n = count(country, filters); if (n > (country === id ? here : 0)) out.push({ id: key, label, filters, country, count: n }); };
  if (f.decade !== null) add('decade', 'Any year', { ...f, decade: null });
  if (f.genre !== null) add('genre', 'Any music', { ...f, genre: null });
  if (f.decade !== null && f.genre !== null) add('all', `Everything from ${byId[id].name}`, { genre: null, decade: null });
  for (const n of byId[id].neighbors) add(n, byId[n].name, f, n);
  return out.slice(0, 6);
}
/** Which genres and years have something here, for the pickers. With no country, the whole world. */
export function choices(id: CountryId | null, f: Filters): { genres: number[]; decades: number[] } {
  const n = (g: Filters) => (id ? count(id, g) : total(g));
  return { genres: GENRES.map((_, genre) => n({ ...f, genre })), decades: DECADES.map((decade) => n({ ...f, decade })) };
}

/** The songs on a record. null when Discogs lists none. */
export async function tracksOf(r: Rec): Promise<Track[] | null> {
  let p = tracks.get(r.country);
  if (!p) { p = get<TracksFile>(`${r.country}.tracks.json`); tracks.set(r.country, p); p.catch(() => tracks.delete(r.country)); }
  const rows = (await p)[r.id]; return rows?.length ? readTracks(rows) : null;
}
/** Others from the same country by the same artist, or on the same label. */
export async function related(r: Rec): Promise<{ artist: Rec[]; label: Rec[] }> {
  const pool = (await all(r.country)).filter((x) => x.id !== r.id);
  const who = (x: Rec): string => x.by ?? x.artist, me = who(r); return { artist: pool.filter((x) => who(x) === me).slice(0, 12), label: r.label ? pool.filter((x) => x.label === r.label && who(x) !== me).slice(0, 12) : [] };
}

// ---------- Where to look a record up ----------
const COVERS = import.meta.env.VITE_COVERS ?? 'https://i.ytimg.com/vi/';
/** The cover's picture: 480 x 360, the sleeve is a square in it (see shared/cover.ts). Readable from here, so it can be a texture. */
export const pictureUrl = (r: Rec): string | null => (r.video ? `${COVERS}${r.video}/hqdefault.jpg` : null);
/** The one to try when the first is gone: videos get taken down, and then their picture answers 404. */
export const spareUrl = (r: Rec): string | null => (r.spare ? `${COVERS}${r.spare}/hqdefault.jpg` : null);
/** Larger pictures of the same video, the best first. Not every video has them: a missing one answers 404. See cropIn in shared/cover.ts. */
export const largePictures = (r: Rec): string[] => (r.video ? ['maxresdefault', 'sddefault'].map((n) => `${COVERS}${r.video}/${n}.jpg`) : []);
const q = (r: Rec, song?: string): string => encodeURIComponent(`${r.by ?? r.artist} ${song ?? r.title.split(' / ')[0]}`.replace(/…/g, ''));
export const links = {
  video: (r: Rec, seconds = 0): string | null => (r.video ? `https://www.youtube.com/watch?v=${r.video}${seconds ? `&t=${seconds}s` : ''}` : null),
  youtube: (r: Rec, song?: string): string => `https://www.youtube.com/results?search_query=${q(r, song)}`,
  spotify: (r: Rec, song?: string): string => `https://open.spotify.com/search/${q(r, song)}`,
  discogs: (r: Rec): string => `https://www.discogs.com/release/${r.id}`,
  /** The small player. It is only loaded when I press play. */
  player: (r: Rec): string | null => (r.video ? `https://www.youtube-nocookie.com/embed/${r.video}?autoplay=1&playsinline=1&rel=0` : null),
};
/** For tests. */
export const _use = (i: CollectionIndex | null): void => { index = i; files.clear(); tracks.clear(); dealt.clear(); };
