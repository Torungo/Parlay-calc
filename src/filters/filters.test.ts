import { describe, expect, it } from 'vitest';
import { DEFAULT_FILTERS } from '@shared/types';
import { activeCount, filterWords, rarityWords } from './words';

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
