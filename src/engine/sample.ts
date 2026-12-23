/** Pure sampling: which pages to ask for, and which cards to keep. Same seed, same answer. */
import type { RawCard } from './discogs';
import { type Songs, withoutRepeats } from './songs';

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
/**
 * One Discogs search. `year` is "1973", "1970-1979" or null.
 * `within` is checked on our side only, for searches without a year: the years a former state existed, and whether
 * records without a year may stay.
 */
export type Query = { country: string | null; genre: string | null; year: string | null; within?: Within | null };
export type Within = { range: string; undated: boolean };
/** What Discogs is asked. */
export const family = (q: Query): string => JSON.stringify([q.country, q.genre, q.year]);
/** What the answer is counted as: the same search with different `within` has different totals. */
export const totalKey = (q: Query): string => (q.within ? `${family(q)}${q.within.range}${q.within.undated}` : family(q));
export const PER_PAGE = 100;
/** Discogs shows no result past number 10,000. */
export const REACH = 10_000;
export const isRange = (y: string | null): boolean => y !== null && y.includes('-');
export const decadeRange = (d: number): string => `${d}-${d + 9}`;
export const yearRange = (a: number, b: number): string | null => (b < a ? null : a === b ? String(a) : `${a}-${b}`);
/** The years two ranges share, or null. */
export function cut(x: string, y: string): string | null {
  const [a, b = a] = x.split('-').map(Number), [c, d = c] = y.split('-').map(Number);
  return yearRange(Math.max(a, c), Math.min(b, d));
}
export const yearsOf = (range: string): string[] => { const [a, b = a] = range.split('-').map(Number); return Array.from({ length: b - a + 1 }, (_, i) => String(a + i)); };
export function inYear(year: number | null, want: string | null): boolean {
  if (want === null) return true;
  if (year === null) return false;
  const [a, b = a] = want.split('-').map(Number);
  return year >= a && year <= b;
}
export const matches = (c: RawCard, q: Query): boolean =>
  (q.country === null || c.country === q.country) && (q.genre === null || c.genres.includes(q.genre)) && inYear(c.year, q.year)
  && (!q.within || (c.year === null ? q.within.undated : inYear(c.year, q.within.range)));

/**
 * Rough share of records per decade. Only decides where to look first while real totals are unknown.
 * It is never shown and never counted. Real totals replace it as soon as they are seen.
 */
const DECADE_GUESS: Record<number, number> = { 1900: 0.002, 1910: 0.003, 1920: 0.008, 1930: 0.008, 1940: 0.01, 1950: 0.04, 1960: 0.1, 1970: 0.18, 1980: 0.21, 1990: 0.18, 2000: 0.12, 2010: 0.1, 2020: 0.04 };
function children(q: Query, rangeWorks: boolean | null): { q: Query; guess: number }[] {
  const span = q.year ?? q.within?.range ?? null, one = (year: string, guess: number) => ({ q: { ...q, year, within: null }, guess });
  if (span !== null && !isRange(span)) return q.year === null ? [one(span, 1)] : [];
  if (span !== null && yearsOf(span).length <= 10) return yearsOf(span).map((y) => one(y, 1));
  return Object.entries(DECADE_GUESS).flatMap(([d, guess]) => {
    const part = span === null ? decadeRange(Number(d)) : cut(decadeRange(Number(d)), span);
    if (part === null) return [];
    const years = yearsOf(part), share = (guess * years.length) / 10;
    return rangeWorks === false ? years.map((y) => one(y, guess / 10)) : [one(part, share)];
  });
}

export type Caps = { sortHave: boolean | null; range: boolean | null };
export type Sort = 'have:asc' | 'have:desc' | 'title:asc' | 'title:desc' | 'date_added:asc' | 'date_added:desc';
/** `r` re-draws the page once the true size is known. `stratum` and `size` say how many records this page stands for. */
export type Plan = { q: Query; page: number; sort: Sort | null; stratum: string; size: number; guessed: boolean; r: number };
/** `own` = one of the country's own names, not a state it shared with others. */
export type Source = { q: Query; total: number; weight: number; own?: boolean };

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
  const out: Plan[] = [], seen = new Set<string>(), own = sources.filter((s) => s.own && s.total > 0);
  // A name that holds a good part of the records gets a page before any other gets two, so Zaire is in every crate of the 1970s.
  const waiting = new Set(sources.filter((s) => s.weight > 0 && s.weight >= sources.reduce((a, x) => a + x.weight, 0) / 5));
  for (let tries = 0; out.length < n && tries < n * 8; tries++) {
    // The first page is always the country's own, so a big shared state can never fill the crate alone.
    const s = weighted(out.length === 0 && own.length ? own : waiting.size ? [...waiting] : sources, (x) => x.weight, rng);
    if (!s) break;
    waiting.delete(s);
    const p = planOne(s, b, rng, caps, known), id = `${family(p.q)}|${p.sort}|${p.page}`;
    if (!seen.has(id)) { seen.add(id); out.push(p); }
  }
  return out;
}

// ---------- Choosing cards ----------
/** `weight` = how many records of the full result this one stands for. */
export type Candidate = { card: RawCard; weight: number };

/**
 * Weighted draw without replacement, and no song twice. `dealt` holds what I was given before: those only come back
 * once nothing new is left.
 */
export const pickCards = (pool: Candidate[], n: number, b: number, rng: Rng, dealt?: Songs): RawCard[] => draw(withoutRepeats([...new Map(pool.map((c) => [c.card.id, c])).values()]), n, b, rng, dealt);
/** The same, for a pool that already has every song once. */
export function draw(songs: Candidate[], n: number, b: number, rng: Rng, dealt?: Songs): RawCard[] {
  const unique = [...songs].sort((x, y) => x.card.id - y.card.id); // input order must not matter
  const haves = unique.map((c) => c.card.rarity.have).filter((h): h is number => h !== null).sort((x, y) => x - y);
  const percentile = (have: number | null) => { if (have === null) return 0.5; // unknown leans neither way
    let lo = 0, hi = haves.length; while (lo < hi) { const m = (lo + hi) >> 1; if (haves[m] < have) lo = m + 1; else hi = m; } return haves.length > 1 ? lo / (haves.length - 1) : 0; };
  const keyed = unique.map((c) => ({ card: c.card, key: -Math.log(1 - rng()) / (Math.max(1e-9, c.weight) * Math.exp(-6 * b * percentile(c.card.rarity.have))) })).sort((x, y) => x.key - y.key).map((c) => c.card);
  const fresh = dealt ? keyed.filter((c) => !dealt.has(c)) : keyed;
  return shuffle((fresh.length ? fresh : keyed).slice(0, n), rng);
}
