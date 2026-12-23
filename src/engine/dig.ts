/** "Released here": a different honest sample of everything that matches, every time. */
import { BASELINE, byId, type Country } from '@shared/countries';
import type { Crate, Filters, WidenOption } from '@shared/types';
import { type Ctx, isOutage, peek, put, saveTotal, staleNotice, TTL } from './cache';
import { type RawCard, toCard } from './discogs';
import { Songs, withoutRepeats } from './songs';
import { bias, type Candidate, draw, family, isRange, matches, pickCards, type Plan, planPages, REACH, rngFrom, type Rng, type Source, totalKey } from './sample';
import { caps, contained, countFor, countryExact, type Name, namesFor, peekAll, peekCount, peekCountry, queryFor, rangeWorks, reachablePages, savedCards, searchPage } from './search';

export const CRATE_SIZE = 60, SPARSE = 12;
const BUDGET = 6, LOAD_ALL_PAGES = 4;

/** Lets the screen move between two pieces of work. */
const breathe = (): Promise<void> => new Promise((r) => { setTimeout(r); });

/** Every song I was dealt since the page opened, so the next dig brings others. */
export const dealt = new Songs();
/** One name per search and seed. The number in front changes when crates are put together differently. */
export async function digKey(country: string, f: Filters, seed: number): Promise<string> {
  const bytes = await crypto.subtle.digest('SHA-256', new TextEncoder().encode(JSON.stringify([4, country, f.genre, f.decade, f.mode, f.rarity, seed])));
  return [...new Uint8Array(bytes)].slice(0, 12).map((b) => b.toString(16).padStart(2, '0')).join('');
}
const crateKey = (digId: string) => `crate:1:${digId}`;
export async function savedCrate(digId: string): Promise<Crate | null> { const c = await peek<Crate>(crateKey(digId), TTL.search); return c && { ...c, fromCache: true }; }
export const saveCrate = (c: Crate): void => put(crateKey(c.digId), 'crate', c.countryId, { ...c, pending: false });

// ---------- Widen ----------
/** One-click ways out of a thin crate. Totals only when we already know them. */
export function widenOptions(c: Country, f: Filters): WidenOption[] {
  const out: WidenOption[] = [];
  const add = (id: string, label: string, patch: WidenOption['patch']) => {
    const { country, ...rest } = patch, to = country ? byId[country] : c, next = { ...f, ...rest };
    const total = next.mode === 'released' ? peekCountry(to, next) : null;
    out.push({ id, label, patch, total });
  };
  if (f.mode === 'artists') add('released', `Released in ${c.name}`, { mode: 'released' });
  if (f.decade !== null) add('decade', 'Any decade', { decade: null });
  if (f.genre !== null) add('genre', 'Any genre', { genre: null });
  if (f.decade !== null && f.genre !== null) add('all', 'Any genre, any decade', { genre: null, decade: null });
  if (f.mode === 'released') add('artists', `Artists from ${c.name}`, { mode: 'artists' });
  const near = c.neighbors.map((id) => byId[id]).filter(Boolean)
    .map((n) => ({ n, known: peekCountry(n, f), size: BASELINE[n.id] ?? 0 }))
    .filter((x) => x.known !== 0).sort((a, b) => (b.known ?? -1) - (a.known ?? -1) || b.size - a.size).slice(0, 4);
  for (const { n } of near) add(`near-${n.id}`, n.name, { country: n.id });
  // An option we know leads to nothing is no help.
  return out.filter((o) => o.total !== 0);
}

// ---------- Sampling ----------
type Loaded = { n: Name; source: Source; total: number; exact: boolean; all: RawCard[] | null };
export type Sample = { pool: Candidate[]; /** the same, every song once */ songs: Candidate[]; searched: Crate['searched']; total: number; exact: boolean; /** every match was seen */ all: boolean; failedPages: number };

/** Fetch enough random pages to choose from. `pages` = how many random pages to aim for. */
export async function sample(names: Name[], f: Filters, rng: Rng, ctx: Ctx, pages: number | null, want = CRATE_SIZE): Promise<Sample> {
  const b = bias(f.rarity), strata = new Map<string, { size: number; cards: Map<number, RawCard> }>();
  if (f.decade !== null || names.some((n) => n.years !== null)) await rangeWorks(ctx); // decides how the searches below are worded
  const before = ctx.network;
  const everything = (): Candidate[] => [...strata.values()].flatMap((s) => [...s.cards.values()].map((card) => ({ card, weight: s.size / s.cards.size })));
  let once: Candidate[] | null = null;
  /** Everything found so far, every song once. */
  const songs = () => (once ??= withoutRepeats(everything()));
  const loaded: Loaded[] = await Promise.all(names.map(async (n) => {
    const q = queryFor(n, f), t = await countFor(q, ctx);
    const exact = t.exact && (t.whole || !contained(n.name) || (await countryExact(ctx)));
    return { n, source: { q, total: t.total, weight: t.total, own: !n.shared }, total: t.total, exact, all: t.total === 0 ? [] : await peekAll(q, ctx.stale ? Infinity : TTL.search) };
  }));
  // Shared states (USSR, Yugoslavia) can bury the country itself. Its own names get at least half of the weight.
  const own = loaded.reduce((a, l) => a + (l.n.shared ? 0 : l.total), 0), shared = loaded.reduce((a, l) => a + (l.n.shared ? l.total : 0), 0);
  if (own > 0 && shared > own) for (const l of loaded) if (!l.n.shared) l.source.weight = (l.total * shared) / own;

  const put2 = (key: string, size: number, cards: RawCard[]) => {
    const s = strata.get(key) ?? { size, cards: new Map<number, RawCard>() };
    s.size = size; once = null;
    for (const c of cards) s.cards.set(c.id, c);
    strata.set(key, s);
  };
  for (const l of loaded) if (l.all?.length) put2(family(l.source.q), l.source.weight, l.all);
  const open = loaded.filter((l) => l.total > 0 && !l.all);
  let failedPages = 0;
  const failures: unknown[] = [];

  const run = async (plans: Plan[]) => {
    const results = await Promise.allSettled(plans.map(async (p) => {
      let got = await searchPage(p.q, p.page, p.sort, ctx);
      if (!got.cards.length && p.page > 1) { // the guess was past the end
        const real = peekCount(p.q)?.total ?? got.items;
        const page = real === null ? 1 : 1 + Math.floor(p.r * Math.max(1, reachablePages(real)));
        if (page !== p.page) got = await searchPage(p.q, page, p.sort, ctx);
      }
      return { p, cards: got.cards.filter((c) => matches(c, p.q)) };
    }));
    for (const r of results) {
      if (r.status === 'rejected') { failures.push(r.reason); failedPages++; continue; }
      const { p, cards } = r.value, l = open.find((x) => x.source.q.country === p.q.country)!, boost = l.source.weight / l.total;
      const plain = p.stratum === family(p.q);
      put2(p.stratum, (plain ? peekCount(p.q)?.total ?? p.size : p.size) * boost, cards);
    }
  };

  const cardsOf = (ls: Loaded[]) => [...strata.values()].reduce((a, s) => a + [...s.cards.values()].filter((c) => ls.some((l) => l.n.name === c.country)).length, 0);
  const needed = open.reduce((a, l) => a + reachablePages(l.total), 0);
  if (open.length && needed <= LOAD_ALL_PAGES && pages === null && open.every((l) => !isRange(l.source.q.year) || caps().range !== false)) {
    await run(open.flatMap((l) => Array.from({ length: reachablePages(l.total) }, (_, i): Plan => ({ q: l.source.q, page: i + 1, sort: null, stratum: family(l.source.q), size: l.total, guessed: false, r: 0 }))));
    // Every page was seen, so near misses can be taken out of the count.
    if (!failedPages) for (const l of open) { const seen = strata.get(family(l.source.q)); if (seen && !l.exact) { l.total = seen.cards.size; l.exact = true; saveTotal(totalKey(l.source.q), { total: l.total, exact: true, whole: true }); } }
  } else if (open.length) {
    const split = open.some((l) => l.total > REACH), aim = pages ?? (b !== 0 || split ? 4 : 3);
    const n = pages ?? Math.min(aim, Math.max(split ? 3 : 2, BUDGET - (ctx.network - before)));
    const known = (q: Source['q']) => peekCount(q)?.total ?? null;
    await run(planPages(open.map((l) => l.source), n, b, rng, caps(), known));
    // Too few usable cards (near misses, duplicates, sorting that did not work): a few more, but not without end.
    if (open.some((l) => l.source.own) && !cardsOf(open.filter((l) => l.source.own)) && !failedPages) await run(planPages(open.filter((l) => l.source.own).map((l) => l.source), 1, 0, rng, caps(), known));
    for (let more = 0; more < 3 && !failedPages; more++) {
      await breathe();
      if (songs().filter((c) => !dealt.has(c.card)).length >= want) break; // enough that I have not been dealt
      await run(planPages(open.map((l) => l.source), 2, b, rng, caps(), known));
    }
  }
  if (!strata.size && failures.length) throw failures[0];
  const abort = failures.find((e) => (e as Error).name === 'AbortError');
  if (abort) throw abort;
  return {
    pool: everything(), songs: songs(), failedPages, all: !failedPages && loaded.every((l) => l.total === 0 || (l.all ?? [...(strata.get(family(l.source.q))?.cards.values() ?? [])]).length >= l.total), total: loaded.reduce((a, l) => a + l.total, 0), exact: loaded.every((l) => l.exact),
    searched: loaded.map((l) => ({ name: l.n.name, total: l.total, historical: l.n.historical })),
  };
}

export async function digReleased(c: Country, f: Filters, seed: number, ctx: Ctx): Promise<Crate> {
  const digId = await digKey(c.id, f, seed), names = namesFor(c, f.decade), rng = rngFrom(digId);
  const base = { digId, countryId: c.id, filters: f, pending: false, artists: null, widen: [] as WidenOption[], repeats: null as number | null };
  const saved = await savedCrate(digId);
  if (saved) return { ...saved, widen: saved.sparse ? widenOptions(c, f) : [] };
  if (!names.length) return { ...base, cards: [], total: 0, totalExact: true, searched: [], sparse: true, widen: widenOptions(c, f), notice: c.discogs.length ? null : `Discogs has no records filed under ${c.name}.`, fromCache: true };
  try {
    const s = await sample(names, f, rng, ctx, null);
    await breathe();
    const { songs } = s, repeats = s.all ? s.pool.length - songs.length : null, sparse = (s.all ? songs.length : s.total) < SPARSE;
    const picked = draw(songs, CRATE_SIZE, bias(f.rarity), rng, dealt), cards = picked.map(toCard), seen = picked.length < Math.min(CRATE_SIZE, songs.length);
    for (const card of picked) dealt.add(card);
    const notice = staleNotice(ctx)
      ?? (s.failedPages ? 'Discogs did not answer every request, so this dig drew from fewer pages than usual.'
      : bias(f.rarity) !== 0 && caps().sortHave === false ? 'Discogs is not sorting by owners right now, so this picks from random pages instead.'
      : !seen ? null : !s.all ? 'You had already seen the other songs that came up this time.' : `${picked.length === 1 ? 'This is the last one' : `These are the last ${picked.length}`} you had not seen yet. The next dig starts over.`);
    const crate: Crate = { ...base, repeats, cards, total: s.total, totalExact: s.exact, searched: s.searched, sparse, widen: sparse ? widenOptions(c, f) : [], notice, fromCache: ctx.network === 0 };
    if (!ctx.stale && !s.failedPages) saveCrate(crate);
    return crate;
  } catch (e) {
    if (!isOutage(e)) throw e;
    const qs = names.map((n) => queryFor(n, f)), cards = await savedCards(qs);
    if (!cards.length) throw e;
    const totals = qs.map((q) => peekCount(q)?.total ?? null), total = totals.every((t) => t !== null) ? totals.reduce<number>((a, t) => a + t!, 0) : null;
    return {
      ...base, cards: pickCards(cards.map((card) => ({ card, weight: 1 })), CRATE_SIZE, bias(f.rarity), rng, dealt).map(toCard), total, totalExact: false,
      searched: names.flatMap((n, i) => (totals[i] === null ? [] : [{ name: n.name, total: totals[i], historical: n.historical }])),
      sparse: total !== null && total < SPARSE, widen: total !== null && total < SPARSE ? widenOptions(c, f) : [],
      notice: `${e.code === 'offline' ? 'Discogs cannot be reached' : 'Discogs is not answering'}, so this crate only has records already saved in this browser.`, fromCache: true,
    };
  }
}
