import type { BuildItems, CrateItem } from '@/props';
import type { ReleaseCard } from '@shared/types';

const record = (card: ReleaseCard): CrateItem => ({ kind: 'record', key: `r${card.id}`, card });
const divider = (id: string, label: string): CrateItem => ({ kind: 'divider', key: `d:${id}`, label });
const OTHER = 'Other genres', NO_YEAR = 'Year unknown';
/** With more groups than this, genres that hold a single record share one "Other genres" card. */
const MANY_GROUPS = 6;

/** A record can have several genres. File it under the one it shares with most of this crate. */
function mainGenres(cards: ReleaseCard[]): string[] {
  const seen = new Map<string, number>();
  for (const c of cards) for (const g of new Set(c.genres)) seen.set(g, (seen.get(g) ?? 0) + 1);
  return cards.map((c) => c.genres.reduce<string | null>((best, g) => (best === null || seen.get(g)! > seen.get(best)! ? g : best), null) ?? OTHER);
}

function group(cards: ReleaseCard[], names: string[]): Map<string, ReleaseCard[]> {
  const out = new Map<string, ReleaseCard[]>();
  cards.forEach((c, i) => { const g = out.get(names[i]); if (g) g.push(c); else out.set(names[i], [c]); });
  return out;
}

export const buildItems: BuildItems = (crate) => {
  const ids = new Set<number>();
  const cards = crate.cards.filter((c) => !ids.has(c.id) && ids.add(c.id)); // keys must be unique
  const { decade, genre } = crate.filters;
  let groups: [string, ReleaseCard[]][];
  if (decade === null || genre !== null) { // by decade, or year by year inside the decade I chose
    const by = group(cards, cards.map((c) => (!c.year ? NO_YEAR : decade === null ? `${Math.floor(c.year / 10) * 10}s` : String(c.year))));
    groups = [...by].sort(([a], [b]) => (a === NO_YEAR ? 1 : b === NO_YEAR ? -1 : a.localeCompare(b)));
  } else {
    let names = mainGenres(cards), by = group(cards, names);
    if (by.size > MANY_GROUPS) { names = names.map((n) => (by.get(n)!.length > 1 ? n : OTHER)); by = group(cards, names); }
    groups = [...by].sort(([a, x], [b, y]) => (a === OTHER ? 1 : b === OTHER ? -1 : y.length - x.length || a.localeCompare(b)));
  }
  return groups.flatMap(([label, list]) => [divider(label, label), ...list.map(record)]);
};
