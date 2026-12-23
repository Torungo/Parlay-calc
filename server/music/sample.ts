/** Pure sampling: which pages to ask for, and which cards to keep. Same seed, same answer. */
import type { RawCard } from './discogs';

export type Rng = () => number;
export function rngFrom(seed: string): Rng {
  let h = 1779033703 ^ seed.length;
  for (let i = 0; i < seed.length; i++) { h = Math.imul(h ^ seed.charCodeAt(i), 3432918353); h = (h << 13) | (h >>> 19); }
  let a = (h ^ (h >>> 16)) >>> 0;
  return () => { a = (a + 0x6d2b79f5) | 0; let t = Math.imul(a ^ (a >>> 15), 1 | a); t = (t + Math.imul(t ^ (t >>> 7), 61 | t)) ^ t; return ((t ^ (t >>> 14)) >>> 0) / 4294967296; };
}
export function shuffle<T>(items: readonly T[], rng: Rng): T[] {
  const a = [...items];
  for (let i = a.length - 1; i > 0; i--) { const j = Math.floor(rng() * (i + 1)); [a[i], a[j]] = [a[j], a[i]]; }
  return a;
}
export function weighted<T>(items: readonly T[], weight: (t: T) => number, rng: Rng): T | null {
  const w = items.map((i) => Math.max(0, weight(i))), sum = w.reduce((a, b) => a + b, 0);
  if (!(sum > 0)) return null;
  let x = rng() * sum;
  for (let i = 0; i < items.length; i++) { x -= w[i]; if (x < 0) return items[i]; }
  return items[w.findLastIndex((v) => v > 0)];
}

// ---------- Searches ----------
/** One Discogs search. `year` is "1973", "1970-1979" or null. */
export type Query = { country: string | null; genre: string | null; style: string | null; year: string | null };
export const family = (q: Query): string => JSON.stringify([q.country, q.genre, q.style, q.year]);
export const PER_PAGE = 100;
/** Discogs shows no result past number 10,000. */
export const REACH = 10_000;
export const isRange = (y: string | null): boolean => y !== null && y.includes('-');
export const decadeRange = (d: number): string => `${d}-${d + 9}`;
export const yearsOf = (range: string): string[] => { const [a, b] = range.split('-').map(Number); return Array.from({ length: b - a + 1 }, (_, i) => String(a + i)); };
export function inYear(year: number | null, want: string | null): boolean {
  if (want === null) return true;
  if (year === null) return false;
  const [a, b = a] = want.split('-').map(Number);
  return year >= a && year <= b;
}
export const matches = (c: RawCard, q: Query): boolean =>
  (q.country === null || c.country === q.country) && (q.genre === null || c.genres.includes(q.genre)) && (q.style === null || c.styles.includes(q.style)) && inYear(c.year, q.year);

/**
 * Rough share of records per decade. Only decides where to look first while real totals are unknown.
 * It is never shown and never counted. Real totals replace it as soon as they are seen.
 */
const DECADE_GUESS: Record<number, number> = { 1900: 0.002, 1910: 0.003, 1920: 0.008, 1930: 0.008, 1940: 0.01, 1950: 0.04, 1960: 0.1, 1970: 0.18, 1980: 0.21, 1990: 0.18, 2000: 0.12, 2010: 0.1, 2020: 0.04 };
function children(q: Query, rangeWorks: boolean | null): { q: Query; guess: number }[] {
  if (q.year === null) {
    const ds = Object.entries(DECADE_GUESS).map(([d, guess]) => ({ q: { ...q, year: decadeRange(Number(d)) }, guess }));
    return rangeWorks === false ? ds.flatMap((d) => yearsOf(d.q.year).map((y) => ({ q: { ...q, year: y }, guess: d.guess / 10 }))) : ds;
  }
  return isRange(q.year) ? yearsOf(q.year).map((y) => ({ q: { ...q, year: y }, guess: 1 })) : [];
}

export type Caps = { sortHave: boolean | null; range: boolean | null };
export type Sort = 'have:asc' | 'have:desc' | 'title:asc' | 'title:desc' | 'date_added:asc' | 'date_added:desc';
/** `r` re-draws the page once the true size is known. `stratum` and `size` say how many records this page stands for. */
export type Plan = { q: Query; page: number; sort: Sort | null; stratum: string; size: number; guessed: boolean; r: number };
export type Source = { q: Query; total: number; weight: number };

/** -1 (well known) to 1 (almost nobody), with a small dead zone around the middle. */
export const bias = (rarity: number): number => { const b = (Math.min(100, Math.max(0, rarity)) - 50) / 50; return Math.abs(b) < 0.06 ? 0 : b; };

export function planOne(s: Source, b: number, rng: Rng, caps: Caps, known: (q: Query) => number | null): Plan {
  if (b !== 0 && caps.sortHave !== false && !(isRange(s.q.year) && caps.range === false) && rng() < Math.abs(b)) {
    const r = rng() ** (1 + 5 * Math.abs(b)), sort: Sort = b > 0 ? 'have:asc' : 'have:desc';
    return { q: s.q, page: pageAt(r, s.total), sort, stratum: `${family(s.q)}${sort}`, size: s.total * Math.abs(b), guessed: false, r };
  }
  return planRandom(s.q, s.total, false, rng, caps, known);
}
const pageAt = (r: number, total: number): number => 1 + Math.floor(r * Math.max(1, Math.ceil(Math.min(total, REACH) / PER_PAGE)));

function planRandom(q: Query, total: number, guessed: boolean, rng: Rng, caps: Caps, known: (q: Query) => number | null): Plan {
  const leaf = (sort: Sort | null, size = total): Plan => {
    const r = rng();
    // A guessed size may be far too high, and a page past the end is a wasted request. So stay in the first half of the guess.
    return { q, page: guessed ? pageAt(r, total / 2) : pageAt(r, total), sort, stratum: family(q), size, guessed, r };
  };
  if (total <= REACH && !(isRange(q.year) && caps.range === false)) return leaf(null);
  const kids = children(q, caps.range);
  // A single year with over 10,000 records: different sort orders reach different ends of it.
  if (!kids.length) return leaf(([null, 'title:asc', 'title:desc', 'date_added:asc', 'date_added:desc'] as const)[Math.floor(rng() * 5)]);
  // Records without a year are in no decade, so now and then look at the undivided search.
  if (q.year === null && rng() < 0.12) return { ...leaf(null, total * 0.12), stratum: `${family(q)}undivided` };
  const sized = kids.map((k) => ({ ...k, total: known(k.q) }));
  const left = Math.max(0, total - sized.reduce((a, k) => a + (k.total ?? 0), 0)), open = sized.reduce((a, k) => a + (k.total === null ? k.guess : 0), 0);
  const size = (k: (typeof sized)[number]) => k.total ?? (open ? (left * k.guess) / open : 0);
  const pick = weighted(sized, size, rng) ?? sized[Math.floor(rng() * sized.length)];
  return planRandom(pick.q, Math.max(1, Math.round(size(pick))), pick.total === null, rng, caps, known);
}

export function planPages(sources: Source[], n: number, b: number, rng: Rng, caps: Caps, known: (q: Query) => number | null): Plan[] {
  const out: Plan[] = [], seen = new Set<string>();
  for (let tries = 0; out.length < n && tries < n * 8; tries++) {
    const s = weighted(sources, (x) => x.weight, rng);
    if (!s) break;
    const p = planOne(s, b, rng, caps, known), id = `${family(p.q)}|${p.sort}|${p.page}`;
    if (!seen.has(id)) { seen.add(id); out.push(p); }
  }
  return out;
}

// ---------- Choosing cards ----------
/** `weight` = how many records of the full result this one stands for. */
export type Candidate = { card: RawCard; weight: number };

/** Weighted draw without replacement. One pressing per master first; other pressings only fill what is left. */
export function pickCards(pool: Candidate[], n: number, b: number, rng: Rng): RawCard[] {
  const unique = [...new Map(pool.map((c) => [c.card.id, c])).values()].sort((x, y) => x.card.id - y.card.id); // input order must not matter
  const haves = unique.map((c) => c.card.rarity.have).sort((x, y) => x - y);
  const percentile = (have: number) => { let lo = 0, hi = haves.length; while (lo < hi) { const m = (lo + hi) >> 1; if (haves[m] < have) lo = m + 1; else hi = m; } return haves.length > 1 ? lo / (haves.length - 1) : 0; };
  const keyed = unique.map((c) => ({ card: c.card, key: -Math.log(1 - rng()) / (Math.max(1e-9, c.weight) * Math.exp(-6 * b * percentile(c.card.rarity.have))) })).sort((x, y) => x.key - y.key);
  const picked: RawCard[] = [], spare: RawCard[] = [], masters = new Set<number>();
  for (const { card } of keyed) {
    if (picked.length >= n) break;
    if (card.masterId !== null && masters.has(card.masterId)) { spare.push(card); continue; }
    if (card.masterId !== null) masters.add(card.masterId);
    picked.push(card);
  }
  return shuffle([...picked, ...spare.slice(0, n - picked.length)], rng);
}
