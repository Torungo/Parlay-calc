import { describe, expect, it } from 'vitest';
import { GENRES, type Rec, type Track } from '@shared/types';
import { byId } from '@shared/countries';
import { breakUp } from './set';
import { sizeFor } from './size';
import { columnsOf, genresOf, inPlace, momentsIn, nothing, pressing, sentence, tempoOf, voiceOf } from './words';

const rec = (p: Partial<Rec> = {}): Rec => ({ id: 1, artist: 'Test Band', title: 'Test Song', year: 1971, country: 'PA', place: null, genres: 0, label: null, catno: null, kind: null, video: null, spare: null, crop: null, tones: null, ...p });
const track = (position: string): Track => ({ position, title: position, duration: null });

describe('what the big lines say', () => {
  it('leaves out what is not known, and never says "unknown" or "null"', () => {
    expect(voiceOf(rec())).toEqual(['Test Band', 'Test Song', 'Panama 1971']);
    expect(voiceOf(rec({ year: null }))[2]).toBe('Panama');
    expect(voiceOf(rec({ country: '' }))[2]).toBe('1971');
    expect(voiceOf(rec({ artist: '', year: null, country: '' }))).toEqual(['Test Song']);
  });
  it('names the country as it was called then', () => { expect(voiceOf(rec({ country: 'CD', place: 'Zaire', year: 1974 }))[2]).toBe('Zaire 1974'); });
  it('reads as a sentence everywhere, also where English wants an article', () => {
    expect(sentence({ genre: null, decade: null }, null)).toEqual(['Any music', 'from any year', 'anywhere']);
    expect([inPlace('US'), inPlace('PH'), inPlace('GH'), inPlace('MV')]).toEqual(['in the United States', 'in the Philippines', 'in Ghana', 'in the Maldives']);
    for (const id of Object.keys(byId)) expect(inPlace(id)).not.toMatch(/the The|undefined/);
  });
  it('says plainly that there is nothing', () => {
    expect(nothing({ genre: 1, decade: 1970 }, 'TV')).toEqual(['No jazz', 'from the 1970s', 'in Tuvalu']);
    expect(nothing({ genre: 2, decade: null }, 'TV')[0]).toBe('No Latin music');
    expect(nothing({ genre: null, decade: null }, 'TV')[0]).toBe('No records');
  });
});

describe('the small print', () => {
  it('uses as much as there is', () => {
    expect(pressing(rec({ kind: 'LP', label: 'Test Records', catno: 'T-1' }))).toBe('LP on Test Records, T-1');
    expect(pressing(rec({ kind: '7"', catno: 'T-1' }))).toBe('7-inch, T-1');
    expect(pressing(rec({ label: 'Test Records', catno: 'none' }))).toBe('Test Records');
    expect(pressing(rec())).toBe('');
  });
  it('writes genres as a list in a sentence', () => { expect(genresOf(rec({ genres: 1 << 0 | 1 << 1 | 1 << 2 }))).toBe('Funk & soul, jazz, Latin music'); expect(genresOf(rec({ genres: (1 << GENRES.length) - 1 })).split(', ')).toHaveLength(GENRES.length); });
});

describe('songs', () => {
  it('puts one side in each column', () => { const [a, b] = columnsOf(['A1', 'A2', 'A3', 'B1', 'B2'].map(track)); expect([a.length, b.length]).toEqual([3, 2]); });
  it('keeps whole sides together on a double album', () => { const [a, b] = columnsOf(['A1', 'A2', 'B1', 'C1', 'C2', 'D1'].map(track)); expect(a.map((t) => t.position)).toEqual(['A1', 'A2', 'B1']); expect(b).toHaveLength(3); });
  it('halves a list without sides, and a record with one song has an empty second column', () => { expect(columnsOf(['1', '2', '3'].map(track)).map((c) => c.length)).toEqual([2, 1]); expect(columnsOf([track('A')]).map((c) => c.length)).toEqual([1, 0]); });
});

describe('times in a note', () => {
  it('finds each with what I wrote behind it', () => {
    expect(momentsIn('1:42 drum break, 2:10 bass')).toEqual([{ seconds: 102, time: '1:42', text: 'drum break' }, { seconds: 130, time: '2:10', text: 'bass' }]);
    expect(momentsIn('intro at 0:07')).toEqual([{ seconds: 7, time: '0:07', text: '' }]);
    expect(momentsIn('1:02:03 last bit')[0].seconds).toBe(3723);
  });
  it('does not take other numbers for times', () => { expect(momentsIn('96 bpm, 4/4, ratio 3:2, TEST-1, 1:75')).toEqual([]); });
});

describe('tapping a tempo', () => {
  const at = (bpm: number, n: number, from = 0): number[] => Array.from({ length: n }, (_, i) => from + (i * 60_000) / bpm);
  it('needs three taps', () => { expect(tempoOf(at(96, 2))).toBeNull(); expect(tempoOf(at(96, 3))).toBe(96); });
  it('evens out an unsteady hand', () => { expect(tempoOf(at(120, 9).map((t, i) => t + (i % 2 ? 14 : -11)))).toBeGreaterThan(116); });
  it('starts over after a pause', () => { expect(tempoOf([...at(60, 5), ...at(140, 6, 12_000)])).toBe(140); });
});

describe('breaking a long name', () => {
  it('makes even lines and prefers the end of a side', () => {
    expect(breakUp('Ritmo de Prueba / Another Side', 2)).toEqual(['Ritmo de Prueba /', 'Another Side']);
    expect(breakUp('one two three four', 2)).toEqual(['one two', 'three four']);
  });
  it('gives up when there are not enough words', () => { expect(breakUp('Donaudampfschifffahrt', 2)).toBeNull(); });
  it('loses nothing, however long the name is', () => { const long = Array.from({ length: 40 }, (_, i) => `word${i}`).join(' '); expect(breakUp(long, 3)!.join(' ')).toBe(long); });
});

describe('room for the words', () => {
  it('keeps the column left of the picture on every wide screen', () => { for (const [w, h] of [[900, 600], [1280, 640], [1536, 864], [1920, 1080], [2560, 1080], [3440, 1440]]) { const s = sizeFor(w, h); expect(s.wide).toBe(true); expect(s.edge + s.W).toBeLessThanOrEqual(w * 0.44 + 1); expect(s.base - s.H).toBeGreaterThan(60); } });
  it('fits a small phone from the bottom up', () => { for (const [w, h, safe] of [[360, 640, 0], [390, 844, 34], [320, 568, 0]]) { const s = sizeFor(w, h, safe); expect(s.wide).toBe(false); expect(s.W).toBe(w - 40); expect(s.base - s.H).toBeGreaterThan(h * 0.4); } });
});
