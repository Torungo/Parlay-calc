import { describe, expect, it } from 'vitest';
import { DEFAULT_FILTERS, type Crate, type ReleaseCard } from '@shared/types';
import { buildItems } from './buildItems';

const card = (id: number, year: number | null, styles: string[] = [], genres: string[] = ['Latin']): ReleaseCard => ({
  id, title: `T${id}`, artist: 'A', year, country: 'Panama', countryId: 'PA', genres, styles, formats: [], label: null, catno: null, thumb: null, cover: null,
  rarity: { have: 1, want: 0, score: 90, tier: 'ghost', label: '' },
});
const crate = (cards: ReleaseCard[], decade: number | null = null) => ({ cards, filters: { ...DEFAULT_FILTERS, decade } }) as Crate;
const shape = (c: Crate) => buildItems(c).map((i) => (i.kind === 'divider' ? i.label : i.card.id));

describe('buildItems', () => {
  it('returns nothing for an empty crate', () => expect(buildItems(crate([]))).toEqual([]));
  it('files by decade, oldest first, unknown years last, keeping the order inside a decade', () =>
    expect(shape(crate([card(1, 1974), card(2, null), card(3, 1968), card(4, 1979), card(5, 0)]))).toEqual(['1960s', 3, '1970s', 1, 4, 'Year unknown', 2, 5]));
  it('files by the most shared style when a decade is chosen, biggest section first', () =>
    expect(shape(crate([card(1, 1971, ['Bolero']), card(2, 1972, ['Salsa', 'Cumbia']), card(3, 1973, ['Cumbia']), card(4, 1974, ['Cumbia'])], 1970))).toEqual(['Cumbia', 2, 3, 4, 'Bolero', 1]));
  it('falls back to the genre when a record has no style', () => expect(shape(crate([card(1, 1971)], 1970))).toEqual(['Latin', 1]));
  it('puts lone styles together at the back once there are many sections', () => {
    const many = ['A', 'B', 'C', 'D', 'E', 'F', 'G'].map((s, i) => card(i + 1, 1970, [s]));
    expect(shape(crate([...many, card(9, 1970, ['A'])], 1970))).toEqual(['A', 1, 9, 'Other styles', 2, 3, 4, 5, 6, 7]);
  });
  it('gives unique keys that stay the same when more records arrive', () => {
    const a = [card(1, 1974), card(1, 1974), card(2, 1981)];
    const before = buildItems(crate(a)).map((i) => i.key), after = buildItems(crate([...a, card(3, 1959), card(4, 1975)])).map((i) => i.key);
    expect(new Set(before).size).toBe(before.length);
    expect(after.filter((k) => before.includes(k))).toEqual(before);
  });
  it('does not change its input', () => { const c = crate([card(2, 1980), card(1, 1970)]); const copy = structuredClone(c); buildItems(c); expect(c).toEqual(copy); });
});
