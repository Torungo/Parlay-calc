import { describe, expect, it } from 'vitest';
import styles from '@shared/styles.json';
import { DEFAULT_FILTERS, GENRES } from '@shared/types';
import { GENRE_STYLES, groupStyles, keepStyle } from './genre-styles';
import { activeCount, filterWords, rarityWords } from './words';

describe('genre to styles map', () => {
  it('covers every genre', () => { expect(Object.keys(GENRE_STYLES).sort()).toEqual([...GENRES].sort()); });
  it.each(GENRES)('%s only lists styles Discogs knows, each once', (g) => {
    const list = GENRE_STYLES[g];
    expect(list.length).toBeGreaterThan(2);
    expect(list.filter((s) => !styles.includes(s))).toEqual([]);
    expect(new Set(list).size).toBe(list.length);
  });
});

describe('style picker', () => {
  it('puts the styles of the genre first and still offers every other one', () => {
    const [first, rest] = groupStyles(styles, 'Latin', '');
    expect(first.title).toBe('Goes with Latin');
    expect(first.styles[0]).toBe('Cumbia');
    expect(first.styles.length + rest.styles.length).toBe(styles.length);
  });
  it('has one group without a genre', () => { expect(groupStyles(styles, null, '').map((g) => g.title)).toEqual(['Every style']); });
  it('finds accents and punctuation from plain letters', () => {
    expect(groupStyles(styles, null, 'kayokyoku')[0].styles).toEqual(['Kayōkyoku']);
    expect(groupStyles(styles, null, 'jazz funk')[0].styles).toEqual(['Jazz-Funk']);
    expect(groupStyles(styles, null, 'pfunk')[0].styles).toEqual(['P.Funk']);
  });
  it('shows names that start with the search first', () => { expect(groupStyles(styles, null, 'funk')[0].styles[0]).toBe('Funk'); });
  it('returns nothing for nonsense', () => { expect(groupStyles(styles, 'Jazz', 'qqqq')).toEqual([]); });
  it('drops a style from another genre when the genre changes', () => {
    expect(keepStyle('Jazz', 'Cumbia')).toBeNull();
    expect(keepStyle('Latin', 'Cumbia')).toBe('Cumbia');
    expect(keepStyle(null, 'Cumbia')).toBe('Cumbia');
  });
});

describe('filter words', () => {
  it('names the rarity slider', () => {
    expect([0, 20, 40, 50, 60, 100].map(rarityWords)).toEqual(['Well known', 'Well known', 'Fairly well known', 'Any rarity', 'Harder to find', 'Almost nobody has this']);
  });
  it('counts and lists what is set', () => {
    expect(activeCount(DEFAULT_FILTERS)).toBe(0);
    expect(filterWords(DEFAULT_FILTERS)).toBe('');
    const f = { ...DEFAULT_FILTERS, genre: 'Latin', decade: 1970, rarity: 90 };
    expect(activeCount(f)).toBe(3);
    expect(filterWords(f)).toBe('Latin, 1970s, Almost nobody has this');
  });
});
