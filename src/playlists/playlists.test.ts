import { describe, expect, it } from 'vitest';
import { ALL_KEYS, joinKey, keyName, NOTES, splitKey } from './keys';
import { chooseMarker, loopOf, mergeOrder, moveItem, readTime, showTime } from './logic';
import { addTap, parseBpm, tempo } from './tempo';

const taps = (times: number[]): number[] => times.reduce<number[]>(addTap, []);
const beats = (bpm: number, n: number, jitter: (i: number) => number = () => 0): number[] => Array.from({ length: n }, (_, i) => 1000 + (i * 60_000) / bpm + jitter(i));

describe('tap tempo', () => {
  it('needs two taps and reads steady ones exactly', () => {
    expect(tempo(taps([1000]))).toBeNull();
    for (const bpm of [40, 60, 92, 120, 174, 240]) expect(tempo(taps(beats(bpm, 8))), String(bpm)).toBeCloseTo(bpm, 1);
    expect(tempo(taps(beats(92.4, 3)))).toBe(92);
    expect(tempo(taps(beats(92.4, 12)))).toBeCloseTo(92.4, 1);
  });
  it('shrugs off uneven taps, one late tap, a missed beat and a stray extra tap', () => {
    expect(Math.abs(tempo(taps(beats(96, 12, (i) => [12, -15, 8, -6, 18, -10][i % 6])))! - 96)).toBeLessThan(1);
    expect(Math.abs(tempo(taps(beats(96, 12, (i) => (i === 6 ? 140 : 0))))! - 96)).toBeLessThan(1);
    expect(tempo(taps(beats(96, 12).filter((_, i) => i !== 5)))).toBeCloseTo(96, 0);
    const extra = beats(96, 12); extra.splice(6, 0, extra[5] + 200);
    expect(Math.abs(tempo(taps(extra))! - 96)).toBeLessThan(1);
  });
  it('starts over after a 2 second pause and ignores a bouncing key', () => {
    const a = taps(beats(120, 6));
    expect(addTap(a, a.at(-1)! + 2001)).toHaveLength(1);
    expect(addTap(a, a.at(-1)! + 1999)).toHaveLength(7);
    expect(addTap(a, a.at(-1)! + 30)).toBe(a);
  });
  it('reads typed tempos', () => {
    expect([parseBpm('92'), parseBpm(' 92,5 '), parseBpm('92.456')]).toEqual([92, 92.5, 92.46]);
    for (const v of ['', 'fast', '9', '401', '-90', '1e2']) expect(parseBpm(v), v).toBeNull();
  });
});

describe('keys', () => {
  it('has 12 notes in both modes and splits them back', () => {
    expect(NOTES).toHaveLength(12);
    expect(new Set(ALL_KEYS).size).toBe(24);
    for (const k of ALL_KEYS) { const { note, minor } = splitKey(k); expect(joinKey(note, minor)).toBe(k); }
    expect(splitKey(null)).toEqual({ note: null, minor: false });
    expect(joinKey(null, true)).toBeNull();
    expect([keyName('Am'), keyName('A#')]).toEqual(['A minor', 'A# major (Bb major)']);
  });
});

describe('times', () => {
  it('reads what I type', () => {
    for (const [v, s] of [['1:42', 102], ['102', 102], ['1:02:03', 3723], ['1:42.5', 102.5], ['1:42,5', 102.5], [' 0:07 ', 7], ['0', 0], ['90', 90]] as const) expect(readTime(v), v).toBe(s);
    for (const v of ['', 'abc', '1:', '1:99', ':30', '-5', '1:2:3:4', '1:75:00']) expect(readTime(v), v).toBeNull();
  });
  it('shows tenths only when there are any, without rounding to 60', () => {
    expect([showTime(102), showTime(102.4), showTime(59.96), showTime(3723.1), showTime(0)]).toEqual(['1:42', '1:42.4', '1:00', '1:02:03.1', '0:00']);
    for (const s of [0, 7.3, 102.4, 3599.9]) expect(readTime(showTime(s))).toBe(s);
  });
});

describe('order and loops', () => {
  it('moves the visible ones and leaves the hidden ones where they are', () => {
    expect(mergeOrder(['a', 'b', 'c', 'd', 'e'], ['e', 'c', 'a'])).toEqual(['e', 'b', 'c', 'd', 'a']);
    expect(moveItem([1, 2, 3], 0, 2)).toEqual([2, 3, 1]);
    expect(moveItem([1, 2, 3], 2, -5)).toEqual([3, 1, 2]);
  });
  it('loops between two markers in time order', () => {
    const m = [{ id: 'a', seconds: 30, note: '' }, { id: 'b', seconds: 10, note: '' }, { id: 'c', seconds: 30.05, note: '' }];
    expect(loopOf(m, ['a', 'b'])).toEqual({ from: 10, to: 30 });
    expect(loopOf(m, ['a'])).toBeNull();
    expect(loopOf(m, ['a', 'c'])).toBeNull();
    expect(loopOf(m, ['a', 'gone'])).toBeNull();
    expect(chooseMarker(['a', 'b'], 'c')).toEqual(['b', 'c']);
    expect(chooseMarker(['a', 'b'], 'a')).toEqual(['b']);
  });
});
