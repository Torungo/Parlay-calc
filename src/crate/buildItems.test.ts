import { describe, expect, it } from 'vitest';
import { DEFAULT_FILTERS, type Crate, type ReleaseCard } from '@shared/types';
import { buildItems } from './buildItems';

const card = (id: number, year: number | null, genres: string[] = ['Latin']): ReleaseCard => ({
  id, title: `T${id}`, artist: 'A', year, country: 'Panama', countryId: 'PA', genres, formats: [], label: null, catno: null, thumb: null, cover: null,
  rarity: { have: 1, want: 0, score: 90, tier: 'ghost', label: '' },
});
const crate = (cards: ReleaseCard[], decade: number | null = null, genre: string | null = null) => ({ cards, filters: { ...DEFAULT_FILTERS, decade, genre } }) as Crate;
const shape = (c: Crate) => buildItems(c).map((i) => (i.kind === 'divider' ? i.label : i.card.id));

describe('buildItems', () => {
  it('returns nothing for an empty crate', () => expect(buildItems(crate([]))).toEqual([]));
  it('files by decade, oldest first, unknown years last, keeping the order inside a decade', () =>
    expect(shape(crate([card(1, 1974), card(2, null), card(3, 1968), card(4, 1979), card(5, 0)]))).toEqual(['1960s', 3, '1970s', 1, 4, 'Year unknown', 2, 5]));
  it('files by the most shared genre when a decade is chosen, biggest section first', () =>
    expect(shape(crate([card(1, 1971, ['Folk']), card(2, 1972, ['Jazz', 'Latin']), card(3, 1973, ['Latin']), card(4, 1974, ['Latin'])], 1970))).toEqual(['Latin', 2, 3, 4, 'Folk', 1]));
  it('files year by year when both are chosen', () => expect(shape(crate([card(1, 1974), card(2, 1971), card(3, 1974), card(4, null)], 1970, 'Latin'))).toEqual(['1971', 2, '1974', 1, 3, 'Year unknown', 4]));
  it('still files a record without a genre', () => expect(shape(crate([card(1, 1971, []), card(2, 1971)], 1970))).toEqual(['Latin', 2, 'Other genres', 1]));
  it('puts lone genres together at the back once there are many sections', () => {
    const many = ['A', 'B', 'C', 'D', 'E', 'F', 'G'].map((s, i) => card(i + 1, 1970, [s]));
    expect(shape(crate([...many, card(9, 1970, ['A'])], 1970))).toEqual(['A', 1, 9, 'Other genres', 2, 3, 4, 5, 6, 7]);
  });
  it('gives unique keys that stay the same when more records arrive', () => {
    const a = [card(1, 1974), card(1, 1974), card(2, 1981)];
    const before = buildItems(crate(a)).map((i) => i.key), after = buildItems(crate([...a, card(3, 1959), card(4, 1975)])).map((i) => i.key);
    expect(new Set(before).size).toBe(before.length);
    expect(after.filter((k) => before.includes(k))).toEqual(before);
  });
  it('does not change its input', () => { const c = crate([card(2, 1980), card(1, 1970)]); const copy = structuredClone(c); buildItems(c); expect(c).toEqual(copy); });
});
