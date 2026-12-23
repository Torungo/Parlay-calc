import type { BuildItems, CrateItem } from '@/props';
import type { ReleaseCard } from '@shared/types';

const record = (card: ReleaseCard): CrateItem => ({ kind: 'record', key: `r${card.id}`, card });
const divider = (id: string, label: string): CrateItem => ({ kind: 'divider', key: `d:${id}`, label });
const OTHER = 'Other styles', NO_YEAR = 'Year unknown';
/** With more groups than this, styles that hold a single record share one "Other styles" card. */
const MANY_GROUPS = 6;

/** Real shelves file a record under the section it shares with others, so use its most common style in this crate. */
function mainStyles(cards: ReleaseCard[]): string[] {
  const seen = new Map<string, number>();
  for (const c of cards) for (const s of new Set(c.styles)) seen.set(s, (seen.get(s) ?? 0) + 1);
  return cards.map((c) => c.styles.reduce<string | null>((best, s) => (best === null || seen.get(s)! > seen.get(best)! ? s : best), null) ?? c.genres[0] ?? OTHER);
}

function group(cards: ReleaseCard[], names: string[]): Map<string, ReleaseCard[]> {
  const out = new Map<string, ReleaseCard[]>();
  cards.forEach((c, i) => { const g = out.get(names[i]); if (g) g.push(c); else out.set(names[i], [c]); });
  return out;
}

export const buildItems: BuildItems = (crate) => {
  const ids = new Set<number>();
  const cards = crate.cards.filter((c) => !ids.has(c.id) && ids.add(c.id)); // keys must be unique
  let groups: [string, ReleaseCard[]][];
  if (crate.filters.decade == null) {
    const by = group(cards, cards.map((c) => (c.year ? `${Math.floor(c.year / 10) * 10}s` : NO_YEAR)));
    groups = [...by].sort(([a], [b]) => (a === NO_YEAR ? 1 : b === NO_YEAR ? -1 : a.localeCompare(b)));
  } else {
    let names = mainStyles(cards), by = group(cards, names);
    if (by.size > MANY_GROUPS) { names = names.map((n) => (by.get(n)!.length > 1 ? n : OTHER)); by = group(cards, names); }
    groups = [...by].sort(([a, x], [b, y]) => (a === OTHER ? 1 : b === OTHER ? -1 : y.length - x.length || a.localeCompare(b)));
  }
  return groups.flatMap(([label, list]) => [divider(label, label), ...list.map(record)]);
};
