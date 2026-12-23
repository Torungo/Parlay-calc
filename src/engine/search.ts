/** Discogs searches with caching, honest totals, and checks of what the service really supports. */
import { COUNTRIES, type Country, DISCOGS_TOTALS } from '@shared/countries';
import type { Filters } from '@shared/types';
import { ApiFailure } from './errors';
import { byScope, cached, type Ctx, forgetTotals, isOutage, meta, peek, peekSmall, peekTotal, saveMeta, saveSmall, saveTotal, type Total, TTL } from './cache';
import { parseSearchResult, type RawCard } from './discogs';
import { type Caps, cut, decadeRange, family, inYear, isRange, matches, PER_PAGE, type Query, REACH, type Sort, totalKey, yearRange, yearsOf } from './sample';
import { INTERACTIVE } from './queue';
import { discogs } from './upstream';

/** `items` is Discogs' own count, null when the page was past the end. */
export type Page = { items: number | null; cards: RawCard[] };
export const caps = (): Caps => ({ sortHave: meta('sort-have'), range: meta('year-range') });

const pageKey = (q: Query, page: number, sort: Sort | null) => `search:1:${family(q)}:${sort ?? ''}:${page}`;
export function readPage(v: unknown): Page {
  const o = v as { pagination?: { items?: unknown }; results?: unknown };
  if (!Array.isArray(o?.results)) throw new ApiFailure('upstream', 'Discogs sent an answer we could not read.');
  const items = Number(o.pagination?.items);
  return { items: Number.isFinite(items) ? items : null, cards: o.results.map(parseSearchResult).filter((c): c is RawCard => c !== null) };
}
export function searchParams(q: Query, page: number, sort: Sort | null): Record<string, string> {
  const p: Record<string, string> = { type: 'release', per_page: String(PER_PAGE), page: String(page) };
  if (q.country) p.country = q.country;
  if (q.genre) p.genre = q.genre;
  if (q.year) p.year = q.year;
  if (sort) [p.sort, p.sort_order] = sort.split(':');
  return p;
}
export async function searchPage(q: Query, page: number, sort: Sort | null, ctx: Ctx): Promise<Page> {
  const got = await cached<Page>(pageKey(q, page, sort), 'search', q.country, TTL.search, ctx, async () => {
    try { return readPage(await discogs('/database/search', searchParams(q, page, sort), ctx)); }
    catch (e) { if (page > 1 && e instanceof ApiFailure && e.code === 'not_found') return { items: null, cards: [] }; throw e; }
  });
  if (sort?.startsWith('have')) learnSort(got.cards, sort === 'have:asc');
  if (page === 1 && !ctx.stale && q.genre === null && q.year === null && isSmall(q.country) && got.items !== null && got.items <= PER_PAGE) saveSmall(q.country!, got.cards);
  if (got.items !== null && !ctx.stale) {
    const good = got.cards.filter((c) => matches(c, q)).length, before = peekTotal(totalKey(q));
    if (page === 1 && got.items <= PER_PAGE) saveTotal(totalKey(q), { total: good, exact: true, whole: true }); // we saw every one of them
    else if (!before?.whole) saveTotal(totalKey(q), { total: got.items, exact: !q.within && good === got.cards.length && before?.exact !== false, whole: false });
  }
  return got;
}

/** Does sort=have really order by "have"? Judged on any page with enough different values. */
export function ordered(cards: RawCard[], asc: boolean): boolean | null {
  const h = cards.map((c) => c.rarity.have).filter((x): x is number => x !== null);
  if (h.length < 20 || new Set(h).size < 4) return null;
  let ok = 0;
  for (let i = 1; i < h.length; i++) if (asc ? h[i] >= h[i - 1] : h[i] <= h[i - 1]) ok++;
  return ok / (h.length - 1) >= 0.93;
}
function learnSort(cards: RawCard[], asc: boolean): void {
  const v = ordered(cards, asc);
  if (v !== null && meta('sort-have') !== v) saveMeta('sort-have', v);
}

// ---------- What Discogs really supports ----------
const UK = (year: string | null): Query => ({ country: 'UK', genre: null, year });
const asking: { range: Promise<boolean> | null; exact: Promise<boolean> | null } = { range: null, exact: null };
/** The year range evidence, on its own so it can be tested. */
export function rangeEvidence(range: { items: number | null; years: (number | null)[] }, undated: number | null): 'yes' | 'no' | 'unsure' {
  const ys = range.years;
  if (ys.length < 20 || ys.some((y) => !inYear(y, '1970-1979')) || range.items === null || undated === null || range.items >= undated) return 'no';
  const all = ys as number[];
  return new Set(all).size >= 4 && Math.max(...all) - Math.min(...all) >= 5 ? 'yes' : 'unsure';
}
/**
 * Does year=1970-1979 mean the whole decade? Judged only on UK records, which exist in every year. The user's own search is never
 * evidence: it may be empty or thin for good reasons. A server that reads the range as "1970" or ignores it is caught here.
 */
export async function rangeWorks(ctx: Ctx): Promise<boolean> {
  const now = meta('year-range');
  if (now !== null) return now;
  return asking.range ??= (async () => {
    const c: Ctx = { ...ctx, signal: undefined, fresh: true, network: 0, priority: INTERACTIVE }; // everything waits for this
    try {
      const [part, all] = await Promise.all([searchPage(UK('1970-1979'), 1, null, c), searchPage(UK(null), 1, null, c)]);
      let v = rangeEvidence({ items: part.items, years: part.cards.map((x) => x.year) }, all.items);
      if (v === 'unsure') { // all inside, but bunched together: then the decade must hold more than its first and last year
        const ends = await Promise.all(['1970', '1979'].map((y) => searchPage(UK(y), 1, null, c)));
        v = ends.every((e) => e.items) && part.items! >= ends[0].items! + ends[1].items! ? 'yes' : 'no';
      }
      saveMeta('year-range', v === 'yes');
      forgetTotals(); // nothing counted under a wrong idea of ranges may stay
      return v === 'yes';
    } finally { ctx.network += c.network; asking.range = null; }
  })();
}

const LOWER = Object.keys(DISCOGS_TOTALS).map((n) => n.toLowerCase());
/** "Guinea" is inside "Equatorial Guinea", "Niger" inside "Nigeria", "Japan" inside "UK, Europe & Japan". */
export const contained = (name: string): boolean => { const n = name.toLowerCase(); return LOWER.some((o) => o !== n && o.includes(n)); };
/**
 * Does country=X return only X? Asked about Samoa (American Samoa), Bohemia (Bohemia and Moravia) and Niger (Nigeria), because all their records fit
 * on one page: a near miss cannot hide on a later one. Until this says yes, no total for a contained name is called exact.
 */
export async function countryExact(ctx: Ctx): Promise<boolean> {
  const now = meta('country-exact');
  if (now !== null) return now;
  return asking.exact ??= (async () => {
    const c: Ctx = { ...ctx, signal: undefined, network: 0, stale: false, priority: INTERACTIVE };
    try {
      const pages = await Promise.all(['Samoa', 'Bohemia', 'Niger'].map(async (name) => ({ name, p: await searchPage(whole(name), 1, null, c) })));
      const v = pages.every(({ name, p }) => p.cards.length > 0 && p.items !== null && p.items <= PER_PAGE && p.cards.every((x) => x.country === name));
      if (!c.stale) saveMeta('country-exact', v);
      return v;
    } catch (e) { if (isOutage(e)) return false; throw e; } // not established is not a yes
    finally { ctx.network += c.network; asking.exact = null; }
  })();
}

/** Discogs names with at most one page of records are fetched whole, once. Then every filter is answered here. */
const isSmall = (name: string | null): boolean => name !== null && (DISCOGS_TOTALS[name] ?? 0) <= PER_PAGE;
const whole = (name: string): Query => ({ country: name, genre: null, year: null });
const complete = (p: Page | null, q: Query): RawCard[] | null => (p && p.items !== null && p.items <= PER_PAGE ? p.cards.filter((c) => matches(c, q)) : null);

const smallAll = (q: Query, ttl = TTL.search): RawCard[] | null => (q.country && isSmall(q.country) ? peekSmall(q.country, ttl)?.filter((c) => matches(c, q)) ?? null : null);
/** Every matching record, when they all fit on one page and we have it. */
export async function peekAll(q: Query, ttl = TTL.search): Promise<RawCard[] | null> {
  const small = smallAll(q, ttl);
  if (small) return small;
  if (isRange(q.year) && caps().range === false) return null; // an empty answer to a range means nothing then
  return complete(await peek<Page>(pageKey(q, 1, null), ttl), q);
}
export function peekCount(q: Query): Total | null {
  const small = smallAll(q);
  return small ? { total: small.length, exact: true, whole: true } : peekTotal(totalKey(q));
}
/** How many records match, from the cache or one request (ten when year ranges turn out not to work). */
export async function countFor(q: Query, ctx: Ctx): Promise<Total> {
  if (!ctx.fresh) { const hit = peekCount(q); if (hit) return hit; }
  if (q.country && isSmall(q.country)) {
    const all = complete(await searchPage(whole(q.country), 1, null, ctx), q);
    if (all) return { total: all.length, exact: true, whole: true };
  }
  if (isRange(q.year) && !(await rangeWorks(ctx))) {
    const each = await Promise.all(yearsOf(q.year!).map((year) => countFor({ ...q, year }, ctx)));
    const sum = { total: each.reduce((a, t) => a + t.total, 0), exact: each.every((t) => t.exact), whole: each.every((t) => t.whole) };
    saveTotal(totalKey(q), sum);
    return sum;
  }
  const p = await searchPage(q, 1, null, ctx);
  if (q.within && p.items !== null && p.items > PER_PAGE && p.items <= 3 * PER_PAGE && !ctx.stale) { // few enough to see them all and leave out the wrong years
    const rest = await Promise.all(Array.from({ length: Math.ceil(p.items / PER_PAGE) - 1 }, (_, i) => searchPage(q, i + 2, null, ctx)));
    const good = new Set([p, ...rest].flatMap((x) => x.cards.filter((c) => matches(c, q)).map((c) => c.id)));
    if (!ctx.stale) saveTotal(totalKey(q), { total: good.size, exact: true, whole: true });
  }
  return peekTotal(totalKey(q), Infinity) ?? { total: p.items ?? 0, exact: false, whole: false };
}

/** Everything cached for these names that fits the filters. Used only when the network is gone. */
export async function savedCards(qs: Query[]): Promise<RawCard[]> {
  const out = new Map<number, RawCard>();
  for (const q of qs) if (q.country) for (const p of await byScope<Page>('search', q.country)) for (const c of p.cards) if (matches(c, q)) out.set(c.id, c);
  return [...out.values()];
}
export const reachablePages = (total: number): number => Math.ceil(Math.min(total, REACH) / PER_PAGE);

// ---------- Countries to Discogs names ----------
export type Name = {
  name: string; historical: boolean;
  /** also covered other countries, like the USSR */
  shared: boolean;
  /** Years in which this name counts for this country. Null for current names. */
  years: string | null;
  /**
   * Whether its records without a year stay in. Only when any such record must be from this country's time in that state: the name is
   * not a present country (Palestine under the Mandate is), and the country was in it from beginning to end. So undated Zaire and
   * undated USSR for Russia stay. Undated USSR for Estonia (from 1940) and undated Yugoslavia for Croatia (until 1991) do not.
   */
  undated: boolean;
};
const present = new Set(COUNTRIES.flatMap((c) => c.discogs)), lives = new Map<string, [number, number]>();
for (const h of COUNTRIES.flatMap((c) => c.historical)) { const l = lives.get(h.name); lives.set(h.name, l ? [Math.min(l[0], h.from), Math.max(l[1], h.to)] : [h.from, h.to]); }

/** Current names first, then earlier states, each only for the years it applied. With a decade, only those that existed in it. */
export function namesFor(c: Country, decade: number | null): Name[] {
  const past = c.historical.filter((h) => decade === null || (h.from <= decade + 9 && h.to >= decade));
  const all: Name[] = [
    ...c.discogs.map((name) => ({ name, historical: false, shared: false, years: null, undated: true })),
    ...past.map((h) => { const [from, to] = lives.get(h.name)!; return { name: h.name, historical: true, shared: h.shared, years: yearRange(h.from, h.to), undated: !present.has(h.name) && h.from === from && h.to === to }; }),
  ];
  return all.filter((n, i) => all.findIndex((m) => m.name === n.name) === i);
}
/** The names that are this country's alone. The map counts these. */
export const ownNames = (c: Country, decade: number | null): Name[] => namesFor(c, decade).filter((n) => !n.shared);

export type Search = Pick<Filters, 'genre' | 'decade'>;
/** The state's own years cut the decade ("Yugoslavia, 1990s" for Croatia asks for 1990-1991), so totals are right too. */
export function queryFor(n: Name, f: Search): Query {
  const base = { country: n.name, genre: f.genre, within: null }, want = f.decade === null ? null : decadeRange(f.decade);
  if (n.years === null) return { ...base, year: want };
  if (want !== null) return { ...base, year: cut(want, n.years) };
  // Undated records cannot be asked for together with a range. A long range without range support would take a request per year.
  if (n.undated || (caps().range === false && yearsOf(n.years).length > 10)) return { ...base, year: null, within: { range: n.years, undated: n.undated } };
  return { ...base, year: n.years };
}
/** Records for a whole country, only from what is already known. With no filters the bundled Discogs totals are real totals too. */
export function peekCountry(c: Country, f: Search, names: Name[] = namesFor(c, f.decade)): number | null {
  let sum = 0;
  for (const n of names) {
    const t = peekCount(queryFor(n, f))?.total ?? (n.years === null && f.genre === null && f.decade === null ? DISCOGS_TOTALS[n.name] ?? null : null);
    if (t === null) return null;
    sum += t;
  }
  return sum;
}
