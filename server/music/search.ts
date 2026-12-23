/** Discogs searches with caching, honest totals, and checks of what the service really supports. */
import { DISCOGS_TOTALS } from '../../shared/countries';
import type { Country } from '../../shared/countries';
import type { Filters } from '../../shared/types';
import { HttpError } from '../lib/http';
import { byScope, cached, type Ctx, forgetTotals, meta, peek, peekTotal, saveMeta, saveTotal, type Total, TTL } from './cache';
import { parseSearchResult, type RawCard } from './discogs';
import { type Caps, decadeRange, family, inYear, isRange, matches, PER_PAGE, type Query, REACH, type Sort, yearsOf } from './sample';
import { discogs } from './upstream';

/** `items` is Discogs' own count, null when the page was past the end. */
export type Page = { items: number | null; cards: RawCard[] };
export const caps = (): Caps => ({ sortHave: meta('sort-have'), range: meta('year-range') });

const pageKey = (q: Query, page: number, sort: Sort | null) => `search:1:${family(q)}:${sort ?? ''}:${page}`;
export function readPage(v: unknown): Page {
  const o = v as { pagination?: { items?: unknown }; results?: unknown };
  if (!Array.isArray(o?.results)) throw new HttpError(502, 'upstream', 'Discogs sent an answer we could not read.');
  const items = Number(o.pagination?.items);
  return { items: Number.isFinite(items) ? items : null, cards: o.results.map(parseSearchResult).filter((c): c is RawCard => c !== null) };
}
export function searchParams(q: Query, page: number, sort: Sort | null): Record<string, string> {
  const p: Record<string, string> = { type: 'release', per_page: String(PER_PAGE), page: String(page) };
  if (q.country) p.country = q.country;
  if (q.genre) p.genre = q.genre;
  if (q.style) p.style = q.style;
  if (q.year) p.year = q.year;
  if (sort) [p.sort, p.sort_order] = sort.split(':');
  return p;
}
export async function searchPage(q: Query, page: number, sort: Sort | null, ctx: Ctx): Promise<Page> {
  const got = await cached<Page>(pageKey(q, page, sort), 'search', q.country, TTL.search, ctx, async () => {
    try { return readPage(await discogs('/database/search', searchParams(q, page, sort), ctx)); }
    catch (e) { if (page > 1 && e instanceof HttpError && e.code === 'not_found') return { items: null, cards: [] }; throw e; }
  });
  if (sort?.startsWith('have')) learnSort(got.cards, sort === 'have:asc');
  if (got.items !== null && !ctx.stale) {
    const good = got.cards.filter((c) => matches(c, q)).length, before = peekTotal(family(q));
    if (page === 1 && got.items <= PER_PAGE) saveTotal(family(q), { total: good, exact: true }); // we saw every one of them
    else saveTotal(family(q), { total: got.items, exact: good === got.cards.length && before?.exact !== false });
  }
  return got;
}

/** Does sort=have really order by "have"? Judged on any page with enough different values. */
export function ordered(cards: RawCard[], asc: boolean): boolean | null {
  const h = cards.map((c) => c.rarity.have);
  if (h.length < 20 || new Set(h).size < 4) return null;
  let ok = 0;
  for (let i = 1; i < h.length; i++) if (asc ? h[i] >= h[i - 1] : h[i] <= h[i - 1]) ok++;
  return ok / (h.length - 1) >= 0.93;
}
function learnSort(cards: RawCard[], asc: boolean): void {
  const v = ordered(cards, asc);
  if (v !== null && meta('sort-have') !== v) saveMeta('sort-have', v);
}

const SENTINEL: Query = { country: 'UK', genre: null, style: null, year: '1970-1979' }; // certainly not empty
/** Does year=1970-1979 work? An empty answer proves nothing by itself, so ask once about something that must exist. */
async function learnRange(q: Query, p: Page, ctx: Ctx): Promise<boolean> {
  const now = meta('year-range');
  if (now !== null) return now;
  let probe = p, want = q.year;
  if (!probe.cards.length) { probe = await searchPage(SENTINEL, 1, null, ctx); want = SENTINEL.year; }
  const works = probe.cards.length > 0 && probe.cards.filter((c) => inYear(c.year, want)).length / probe.cards.length >= 0.9;
  saveMeta('year-range', works);
  if (!works) forgetTotals(); // some may have been counted with ranges
  return works;
}

/** Discogs names with at most one page of records are fetched whole, once. Then every filter is answered on this computer. */
const isSmall = (name: string | null): boolean => name !== null && (DISCOGS_TOTALS[name] ?? 0) <= PER_PAGE;
const whole = (name: string): Query => ({ country: name, genre: null, style: null, year: null });
const complete = (p: Page | null, q: Query): RawCard[] | null => (p && p.items !== null && p.items <= PER_PAGE ? p.cards.filter((c) => matches(c, q)) : null);

/** Every matching record, when they all fit on one page and we have it. */
export function peekAll(q: Query, ttl = TTL.search): RawCard[] | null {
  if (q.country && isSmall(q.country)) { const all = complete(peek<Page>(pageKey(whole(q.country), 1, null), ttl), q); if (all) return all; }
  if (isRange(q.year) && caps().range === false) return null; // an empty answer to a range means nothing then
  return complete(peek<Page>(pageKey(q, 1, null), ttl), q);
}
export function peekCount(q: Query): Total | null {
  if (q.country && isSmall(q.country)) { const all = peekAll(q); if (all) return { total: all.length, exact: true }; }
  return peekTotal(family(q));
}
/** How many records match, from the cache or one request (ten when year ranges turn out not to work). */
export async function countFor(q: Query, ctx: Ctx): Promise<Total> {
  if (!ctx.fresh) { const hit = peekCount(q); if (hit) return hit; }
  if (q.country && isSmall(q.country)) {
    const all = complete(await searchPage(whole(q.country), 1, null, ctx), q);
    if (all) return { total: all.length, exact: true };
  }
  if (isRange(q.year)) {
    if (caps().range !== false) {
      const p = await searchPage(q, 1, null, ctx);
      if (ctx.stale || (await learnRange(q, p, ctx))) return peekTotal(family(q), Infinity) ?? { total: p.items ?? 0, exact: false };
    }
    const each = await Promise.all(yearsOf(q.year!).map((year) => countFor({ ...q, year }, ctx)));
    const sum = { total: each.reduce((a, t) => a + t.total, 0), exact: each.every((t) => t.exact) };
    saveTotal(family(q), sum);
    return sum;
  }
  const p = await searchPage(q, 1, null, ctx);
  return peekTotal(family(q), Infinity) ?? { total: p.items ?? 0, exact: false };
}

/** Everything cached for these names that fits the filters. Used only when the network is gone. */
export function savedCards(qs: Query[]): RawCard[] {
  const out = new Map<number, RawCard>();
  for (const q of qs) if (q.country) for (const p of byScope<Page>('search', q.country)) for (const c of p.cards) if (matches(c, q)) out.set(c.id, c);
  return [...out.values()];
}
export const reachablePages = (total: number): number => Math.ceil(Math.min(total, REACH) / PER_PAGE);

// ---------- Countries to Discogs names ----------
export type Name = { name: string; historical: boolean; /** also covered other countries, like the USSR */ shared: boolean };
/** Current names first, then earlier states. With a decade, only those that existed in it. */
export function namesFor(c: Country, decade: number | null): Name[] {
  const past = c.historical.filter((h) => decade === null || (h.from <= decade + 9 && h.to >= decade));
  const all: Name[] = [...c.discogs.map((name) => ({ name, historical: false, shared: false })), ...past.map((h) => ({ name: h.name, historical: true, shared: h.shared }))];
  return all.filter((n, i) => all.findIndex((m) => m.name === n.name) === i);
}
export type Search = Pick<Filters, 'genre' | 'style' | 'decade'>;
export const queryFor = (name: string, f: Search): Query => ({ country: name, genre: f.genre, style: f.style, year: f.decade === null ? null : decadeRange(f.decade) });
/** Records for a whole country, only from what is already known. With no filters the bundled Discogs totals are real totals too. */
export function peekCountry(c: Country, f: Search): number | null {
  let sum = 0;
  for (const n of namesFor(c, f.decade)) {
    const t = peekCount(queryFor(n.name, f))?.total ?? (f.genre === null && f.style === null && f.decade === null ? DISCOGS_TOTALS[n.name] ?? null : null);
    if (t === null) return null;
    sum += t;
  }
  return sum;
}
