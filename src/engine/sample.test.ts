import { describe, expect, it } from 'vitest';
import type { RawCard } from './discogs';
import { rarity } from './rarity';
import { Songs } from './songs';
import { bias, type Candidate, cut, family, inYear, matches, pickCards, planPages, type Query, rngFrom, weighted, yearsOf } from './sample';

const q = (o: Partial<Query> = {}): Query => ({ country: 'Panama', genre: null, year: null, ...o });
const card = (id: number, have = 0, masterId: number | null = null, more: Partial<RawCard> = {}): RawCard => ({ id, title: `Song ${id}`, artist: 'a', rawArtist: 'a', year: 1975, country: 'Panama', countryId: 'PA', genres: ['Latin'], formats: [], label: null, catno: null, thumb: null, cover: null, rarity: rarity(have, 0), masterId, ...more });
const open = { sortHave: null, range: null }, none = () => null;

describe('filters', () => {
  it('needs the exact country text', () => {
    expect(matches(card(1), q())).toBe(true);
    expect(matches(card(1, 0, null, { country: 'Papua New Guinea' }), q({ country: 'Guinea' }))).toBe(false);
    expect(matches(card(1), q({ year: '1970-1979', genre: 'Latin'  }))).toBe(true);
    expect(matches(card(1, 0, null, { year: null }), q({ year: '1970-1979' }))).toBe(false); expect(matches(card(1), q({ genre: 'Jazz' }))).toBe(false);
  });
  it('reads years', () => { expect(inYear(1979, '1970-1979')).toBe(true); expect(inYear(1980, '1970-1979')).toBe(false); expect(inYear(1973, '1973')).toBe(true); expect(yearsOf('1970-1979')).toHaveLength(10); });
});

describe('page plans', () => {
  it('is the same for the same seed and different for another', () => {
    const p = (s: string) => JSON.stringify(planPages([{ q: q(), total: 9000, weight: 9000 }], 4, 0, rngFrom(s), open, none));
    expect(p('a')).toBe(p('a')); expect(p('a')).not.toBe(p('b'));
  });
  it('covers the full range of pages, not just the first', () => {
    const pages = new Set<number>();
    for (let i = 0; i < 400; i++) for (const p of planPages([{ q: q(), total: 1684, weight: 1 }], 3, 0, rngFrom(`s${i}`), open, none)) { expect(p.page).toBeGreaterThanOrEqual(1); expect(p.page).toBeLessThanOrEqual(17); pages.add(p.page); }
    expect(pages.size).toBe(17);
  });
  it('splits a decade over 10,000 into years, weighted by the sizes it knows', () => {
    const totals: Record<string, number> = Object.fromEntries(yearsOf('1960-1969').map((y) => [y, y === '1969' ? 9000 : y === '1960' ? 0 : 500])), seen: Record<string, number> = {};
    for (let i = 0; i < 500; i++) for (const p of planPages([{ q: q({ year: '1960-1969' }), total: 13_000, weight: 1 }], 1, 0, rngFrom(`${i}`), open, (x) => totals[x.year!] ?? null)) {
      expect(p.q.year).toMatch(/^196\d$/); expect(p.page).toBeLessThanOrEqual(p.q.year === '1969' ? 90 : 5); expect(p.sort).toBeNull(); seen[p.q.year!] = (seen[p.q.year!] ?? 0) + 1;
    }
    expect(seen[1960]).toBeUndefined(); expect(seen[1969]).toBeGreaterThan(300); expect(seen[1969]).toBeLessThan(400); expect(Object.keys(seen)).toHaveLength(9);
  });
  it('goes decade then year when no decade is set, and still looks at undated records', () => {
    const kinds = new Set<string>();
    for (let i = 0; i < 300; i++) for (const p of planPages([{ q: q({ country: 'US' }), total: 4_600_000, weight: 1 }], 1, 0, rngFrom(`${i}`), open, none)) { kinds.add(p.q.year === null ? 'all' : p.q.year.includes('-') ? 'decade' : 'year'); expect(p.page).toBeLessThanOrEqual(100); }
    expect(kinds.has('year')).toBe(true); expect(kinds.has('all')).toBe(true);
  });
  it('uses single years when ranges do not work', () => { for (const p of planPages([{ q: q({ year: '1970-1979' }), total: 800, weight: 1 }], 4, 0.9, rngFrom('x'), { sortHave: true, range: false }, none)) { expect(p.q.year).toMatch(/^197\d$/); expect(p.sort).toBeNull(); } });
  it('reaches a single year over 10,000 from several sides', () => {
    const sorts = new Set<string | null>();
    for (let i = 0; i < 100; i++) for (const p of planPages([{ q: q({ year: '1975' }), total: 50_000, weight: 1 }], 1, 0, rngFrom(`${i}`), open, none)) { sorts.add(p.sort); expect(p.page).toBeLessThanOrEqual(100); }
    expect(sorts.size).toBe(5);
  });
  it('sorts by owners only when leaning, and only while that works', () => {
    const p = (b: number, sortHave: boolean | null) => planPages([{ q: q(), total: 5000, weight: 1 }], 4, b, rngFrom('z'), { sortHave, range: null }, none).map((x) => x.sort);
    expect(p(1, true)).toEqual(Array(4).fill('have:asc')); expect(p(-1, null)).toEqual(Array(4).fill('have:desc')); expect(p(0, true)).toEqual(Array(4).fill(null)); expect(p(1, false)).toEqual(Array(4).fill(null));
  });
});

describe('own names', () => {
  it('always plan one page of the country itself', () => {
    for (let i = 0; i < 200; i++) expect(planPages([{ q: q({ country: 'Croatia' }), total: 150, weight: 1, own: true }, { q: q({ country: 'Yugoslavia' }), total: 9000, weight: 9000, own: false }], 3, i % 2 ? 0.8 : 0, rngFrom(`${i}`), open, none)[0].q.country).toBe('Croatia');
  });
  it('cuts year ranges', () => {
    expect([cut('1990-1999', '1918-1991'), cut('1990-1999', '1980-1990'), cut('1990-1999', '1918-1980'), cut('1920-1948', '1920-1948')]).toEqual(['1990-1991', '1990', null, '1920-1948']);
    for (let i = 0; i < 200; i++) for (const p of planPages([{ q: q({ year: '1918-1991' }), total: 60_000, weight: 1 }], 2, 0, rngFrom(`${i}`), { sortHave: true, range: i % 2 === 0 }, none)) { const [a, b = a] = p.q.year!.split('-').map(Number); expect(a).toBeGreaterThanOrEqual(1918); expect(b).toBeLessThanOrEqual(1991); expect(b - a).toBeLessThan(10); if (i % 2) expect(a).toBe(b); }
  });
});

describe('choosing cards', () => {
  const pool = (n: number): Candidate[] => Array.from({ length: n }, (_, i) => ({ card: card(i + 1, i), weight: 1 }));
  it('does not depend on the order things arrived in', () => {
    const p = pool(300), ids = (x: Candidate[]) => pickCards(x, 60, 0.3, rngFrom('s')).map((c) => c.id);
    expect(ids(p)).toEqual(ids([...p].reverse())); expect(new Set(ids([...p, ...p])).size).toBe(60);
  });
  it('leans the way the slider points', () => {
    const mean = (r: number) => pickCards(pool(400), 60, bias(r), rngFrom('s')).reduce((a, c) => a + (c.rarity.have ?? 0), 0) / 60;
    expect(mean(100)).toBeLessThan(120); expect(mean(0)).toBeGreaterThan(280); expect(mean(50)).toBeGreaterThan(150); expect(mean(50)).toBeLessThan(250); expect(bias(51)).toBe(0);
  });
  it('treats unknown owner counts as neither rare nor common', () => {
    const share = (r: number) => { let n = 0; for (let i = 0; i < 30; i++) n += pickCards([...pool(200), ...Array.from({ length: 200 }, (_, k) => ({ card: { ...card(1000 + k), rarity: rarity(null, null) }, weight: 1 }))], 60, bias(r), rngFrom(`${i}`)).filter((c) => c.rarity.have === null).length; return n / 1800; };
    expect(share(50)).toBeGreaterThan(0.4); expect(share(50)).toBeLessThan(0.6); expect(Math.abs(share(100) - share(0))).toBeLessThan(0.08);
  });
  it('shows one pressing per song, however much room there is', () => {
    const same = Array.from({ length: 50 }, (_, i) => ({ card: card(i + 1, 0, 99), weight: 1 })), others = Array.from({ length: 30 }, (_, i) => ({ card: card(100 + i), weight: 1 }));
    expect(pickCards([...same, ...others], 60, 0, rngFrom('a'))).toHaveLength(31); expect(pickCards(same, 60, 0, rngFrom('a'))).toHaveLength(1);
  });
  it('gives me what I have not been dealt, and starts over when nothing is left', () => {
    const p = pool(100), dealt = new Songs(), first = pickCards(p, 60, 0, rngFrom('a'), dealt); first.forEach((c) => dealt.add(c));
    const second = pickCards(p, 60, 0, rngFrom('b'), dealt); expect(second).toHaveLength(40); expect(second.some((c) => first.includes(c))).toBe(false); second.forEach((c) => dealt.add(c));
    expect(pickCards(p, 60, 0, rngFrom('c'), dealt)).toHaveLength(60);
  });
  it('gives every name with a good part of the records a page first', () => {
    const s = (country: string, total: number) => ({ q: q({ country }), total, weight: total, own: true });
    for (let i = 0; i < 60; i++) expect(new Set(planPages([s('Zaire', 771), s('Congo', 608)], 2, 0, rngFrom(`${i}`), { sortHave: true, range: true }, () => null).map((p) => p.q.country)).size).toBe(2);
  });
  it('draws strata by their real size', () => {
    let big = 0;
    for (let i = 0; i < 40; i++) big += pickCards([...Array.from({ length: 100 }, (_, k) => ({ card: card(k + 1), weight: 90 })), ...Array.from({ length: 100 }, (_, k) => ({ card: card(k + 500), weight: 10 }))], 20, 0, rngFrom(`${i}`)).filter((c) => c.id < 500).length;
    expect(big / 800).toBeGreaterThan(0.83); expect(big / 800).toBeLessThan(0.95);
  });
  it('weighted ignores zero weights', () => { const r = rngFrom('w'); for (let i = 0; i < 50; i++) expect(weighted(['a', 'b'], (x) => (x === 'a' ? 0 : 1), r)).toBe('b'); expect(weighted(['a'], () => 0, r)).toBeNull(); });
  it('names searches apart', () => { expect(family(q({ genre: 'a,b' }))).not.toBe(family(q({ genre: 'a', year: 'b' }))); });
});
