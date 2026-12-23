import { describe, expect, it } from 'vitest';
import { americanToDecimal, blendProb, decimalToAmerican, devigTwoWay, fairAmerican } from '../src/lib/odds';
import { jointHit, noPush, probOf, reweight, settle, toJoint, type Joint } from '../src/lib/engine/joint';
import { simulateNfl } from '../src/lib/engine/nfl';
import { simulateNba } from '../src/lib/engine/nba';
import { nflBase, runSim } from '../src/lib/pipeline';
import { gradeEntry, gradeParlay, gradePick, recordPrediction } from '../src/lib/grade';
import { buildParlays, conflict, legsOf, parlayMath, swapLeg, type BuildInput, type Leg } from '../src/lib/parlay';
import { american, parseInjuries, parseScoreboard } from '../src/lib/adapters/espn';
import { matches, parseOddsApi } from '../src/lib/adapters/oddsapi';
import { liveState } from '../src/lib/client/live';
import type { GameCard, LedgerEntry } from '../src/lib/types';
import { events, injuries } from './mock-espn';

describe('odds conversion', () => {
  it('American to decimal and back', () => {
    expect(americanToDecimal(150)).toBeCloseTo(2.5);
    expect(americanToDecimal(-200)).toBeCloseTo(1.5);
    expect(americanToDecimal(100)).toBe(2);
    expect(americanToDecimal(-100)).toBe(2);
    for (const a of [-450, -110, 100, 105, 260, 1200]) expect(decimalToAmerican(americanToDecimal(a))).toBe(a);
  });
  it('rejects impossible prices', () => { for (const x of [0, 50, -99, NaN]) expect(() => americanToDecimal(x)).toThrow(); });
  it('fair odds', () => { expect(fairAmerican(0.5)).toBe(100); expect(fairAmerican(0.75)).toBe(-300); expect(fairAmerican(0.2)).toBe(400); expect(fairAmerican(1)).toBeNull(); });
});

describe('margin removal', () => {
  it('even prices are 50/50', () => expect(devigTwoWay(-110, -110)[0]).toBeCloseTo(0.5, 6));
  it('sums to 1 and is below the raw implied chance on both sides', () => {
    const [f, d] = devigTwoWay(-364, 291);
    expect(f + d).toBeCloseTo(1, 9);
    expect(f).toBeLessThan(364 / 464);
    expect(d).toBeLessThan(100 / 391);
  });
  it('blend ends', () => { expect(blendProb(0.7, 0.5, 1)).toBeCloseTo(0.5); expect(blendProb(0.7, 0.5, 0)).toBeCloseTo(0.7); expect(blendProb(0.7, 0.5, 0.5)).toBeGreaterThan(0.5); });
});

const J: Joint = { n: 100, cells: [24, 21, 30, 27, 20, 20, 17, 24, 40, 20, 20, 10] };
describe('push handling', () => {
  it('settles spreads, totals and ties', () => {
    expect(settle({ market: 'spread', side: 'home', line: -3 }, 24, 21)).toBe(0);
    expect(settle({ market: 'spread', side: 'away', line: 3 }, 24, 21)).toBe(0);
    expect(settle({ market: 'spread', side: 'home', line: -2.5 }, 24, 21)).toBe(1);
    expect(settle({ market: 'total', side: 'over', line: 45 }, 24, 21)).toBe(0);
    expect(settle({ market: 'ml', side: 'home' }, 20, 20)).toBe(0);
  });
  it('counts pushes separately', () => {
    const p = probOf(J, { market: 'spread', side: 'home', line: -3 });
    expect(p).toEqual({ win: 0.2, push: 0.3, lose: 0.5 });
    expect(noPush(p)).toBeCloseTo(0.2 / 0.7);
  });
  it('same-game joint chance is counted, not multiplied', () => {
    const a = { market: 'ml', side: 'home' } as const, b = { market: 'total', side: 'over', line: 44.5 } as const;
    expect(jointHit(J, [a, b])).toBeCloseTo(50 / 90);
  });
  it('reweighting hits the target and keeps impossible results impossible', () => {
    const s = { market: 'ml', side: 'home' } as const;
    expect(noPush(probOf(reweight(J, [{ sel: s, p: 0.7 }]), s))).toBeCloseTo(0.7, 6);
  });
});

describe('simulation engines', () => {
  it('runs exactly 100,000 and repeats with the same seed', () => {
    const b = nflBase(24, 20), x = runSim(b, 99), y = runSim(b, 99), z = runSim(b, 100);
    expect(x.summary.n).toBe(100000);
    expect(x.joint.cells.filter((_, i) => i % 3 === 2).reduce((a, c) => a + c, 0)).toBe(100000);
    expect(x.joint).toEqual(y.joint);
    expect(x.joint).not.toEqual(z.joint);
    expect(x.summary.meanHome).toBeCloseTo(24, 0);
    expect(x.summary.meanAway).toBeCloseTo(20, 0);
  });
  it('NFL margins cluster on 3 and 7', () => {
    const r = simulateNfl({ zHome: 1, zAway: 0, sd: 1.5 }, 5), c = new Array(60).fill(0);
    r.home.forEach((h, i) => c[Math.abs(h - r.away[i])]++);
    expect(c[3]).toBeGreaterThan(c[2] * 1.8); expect(c[3]).toBeGreaterThan(c[4] * 1.8); expect(c[7]).toBeGreaterThan(c[8] * 1.3);
  });
  it('NFL overtime: regular season can tie, playoffs cannot', () => {
    const even = { zHome: 0, zAway: 0, sd: 1.5 };
    const ties = (r: { home: Uint8Array; away: Uint8Array }) => r.home.reduce((s, h, i) => s + (h === r.away[i] ? 1 : 0), 0);
    const reg = ties(simulateNfl(even, 3)), post = ties(simulateNfl({ ...even, playoffs: true }, 3));
    expect(reg).toBeGreaterThan(100); expect(reg).toBeLessThan(2000); expect(post).toBe(0);
  });
  it('NBA never ends level', () => {
    const r = simulateNba({ pace: 99, pppHome: 1.15, pppAway: 1.15 }, 3);
    expect(r.home.some((h, i) => h === r.away[i])).toBe(false);
  });
  it('live games restart from the real score and clock', () => {
    const nba = { league: 'nba', pace: 99, pppHome: 1.15, pppAway: 1.15, playoffs: false } as const;
    expect(runSim(nba, 1, { home: 100, away: 80, secs: 60 }).summary.homeWin).toBeGreaterThan(0.999);
    const one = runSim(nba, 1, { home: 100, away: 99, secs: 5, poss: 'home' }).summary;
    expect(one.homeWin).toBeGreaterThan(0.7);
    expect(runSim(nba, 1, { home: 100, away: 100, secs: 120, ot: true }).summary.homeWin).toBeCloseTo(0.5, 1);
    const nfl = nflBase(22, 22), down4 = (y: number) => runSim(nfl, 1, { home: 20, away: 24, secs: 90, poss: 'home', yardsToEndzone: y, down: 1 }).summary.homeWin;
    expect(down4(10)).toBeGreaterThan(down4(80));
    expect(runSim(nfl, 1, { home: 20, away: 24, secs: 0 }).summary.awayWin).toBe(1);
    expect(runSim(nfl, 1, { home: 27, away: 24, secs: 90, poss: 'home', yardsToEndzone: 60, down: 1 }).summary.homeWin).toBeGreaterThan(0.85);
  });
});

const now = Date.parse('2026-12-23T06:00:00Z');
function cards(): GameCard[] {
  return (['nba', 'nfl'] as const).flatMap((l) => {
    const r = parseScoreboard({ events: events[l] }, l);
    return r.games.map((g) => {
      const o = r.odds.get(g.id);
      const t = (x: { a: number; b: number }) => { const m = devigTwoWay(x.a, x.b)[0]; return { model: m, market: m, final: m, push: 0 }; };
      return { ...g, odds: o ? { draftkings: o } : {}, priced: o ? { draftkings: { ml: o.ml ? t({ a: o.ml.home, b: o.ml.away }) : { model: 0.5, market: null, final: 0.5, push: 0 }, spread: o.spread && t({ a: o.spread.home, b: o.spread.away }), total: o.total && t({ a: o.total.over, b: o.total.under }) } } : {}, sim: null };
    });
  });
}
const pool: Leg[] = cards().filter((g) => g.status === 'pre').flatMap((g) => legsOf(g, 'draftkings'));
const input = (o: Partial<BuildInput>): BuildInput => ({ pool, legs: 3, target: 5, minHit: 0, markets: ['ml', 'spread', 'total'], leagues: ['nfl', 'nba'], now, exclude: [], locked: [], sameGame: false, seed: 7, ...o });

describe('parlay maths', () => {
  const leg = (o: Partial<Leg>): Leg => ({ ...pool[0], ...o });
  it('multiplies odds and chances', () => {
    const m = parlayMath([leg({ gameId: 'a', key: 'a', dec: 2, p: 0.5 }), leg({ gameId: 'b', key: 'b', dec: 1.5, p: 0.6 })]);
    expect(m.dec).toBeCloseTo(3); expect(m.american).toBe(200); expect(m.p).toBeCloseTo(0.3); expect(m.breakEven).toBeCloseTo(1 / 3); expect(m.evPer100).toBeCloseTo(-10); expect(m.estimate).toBe(false);
  });
  it('same-game legs use the joint count and are marked as an estimate', () => {
    const x = leg({ gameId: 'g', key: 'g|ml|home', sel: { market: 'ml', side: 'home' }, dec: 2, p: 0.555 }), y = leg({ gameId: 'g', key: 'g|total|over', sel: { market: 'total', side: 'over', line: 44.5 }, dec: 1.9, p: 0.6 });
    const m = parlayMath([x, y], new Map([['g', J]]));
    expect(m.p).toBeCloseTo(50 / 90); expect(m.estimate).toBe(true); expect(m.dec).toBeLessThan(3.8);
    expect(() => parlayMath([x, y])).toThrow();
  });
  it('spots duplicate, contradictory and redundant legs', () => {
    const h = leg({ gameId: 'g', key: 'h', sel: { market: 'ml', side: 'home' } }), a = leg({ gameId: 'g', key: 'a', sel: { market: 'ml', side: 'away' } });
    expect(conflict(h, h)).toBe('duplicate'); expect(conflict(h, a)).toBe('contradiction');
    expect(conflict(leg({ gameId: 'g', key: 's', sel: { market: 'spread', side: 'away', line: -3.5 } }), h, J)).toBe('contradiction');
    expect(conflict(leg({ gameId: 'g', key: 's', sel: { market: 'spread', side: 'home', line: 7.5 } }), h, J)).toBe('redundant');
  });
});

describe('parlay builder on real 23 Dec 2026 odds', () => {
  for (const [legs, target] of [[2, 2], [2, 3], [3, 5], [4, 10], [5, 25], [6, 50], [8, 100], [12, 100], [3, 7.5]] as const) {
    it(`${legs} legs at ${target}x`, () => {
      const r = buildParlays(input({ legs, target }));
      if (!r.ok) throw new Error(r.reason);
      expect(r.options.length).toBeGreaterThanOrEqual(6);
      for (const o of r.options) {
        expect(o.legs).toHaveLength(legs);
        expect(o.dec / target).toBeGreaterThanOrEqual(0.85 - 1e-9); expect(o.dec / target).toBeLessThanOrEqual(1.15 + 1e-9);
        expect(new Set(o.legs.map((l) => l.gameId)).size).toBe(legs);
        expect(o.legs.every((l) => Date.parse(l.start) > now)).toBe(true);
      }
      for (let i = 0; i < r.options.length; i++) for (let j = 0; j < i; j++) {
        const k = new Set(r.options[j].legs.map((l) => l.key));
        expect(r.options[i].legs.filter((l) => k.has(l.key)).length).toBeLessThanOrEqual(legs / 2);
      }
      expect(r.options[0].label).toBe('Safest');
      expect(r.options[0].p).toBe(Math.max(...r.options.map((o) => o.p)));
    });
  }
  it('respects locks, exclusions, league, dates and minimum hit chance', () => {
    const lock = pool.find((l) => l.gameId === '401873145' && l.sel.market === 'ml' && l.sel.side === 'away')!;
    const r = buildParlays(input({ legs: 4, target: 5, locked: [lock], exclude: ['nba:BOS'], minHit: 0.55, leagues: ['nba'] }));
    if (!r.ok) throw new Error(r.reason);
    for (const o of r.options) {
      expect(o.legs.some((l) => l.key === lock.key)).toBe(true);
      const rest = o.legs.filter((l) => l.key !== lock.key);
      expect(rest.every((l) => l.p >= 0.55 && l.league === 'nba' && !l.matchup.includes('BOS'))).toBe(true);
    }
  });
  it('never uses a game that has started', () => {
    const late = Date.parse('2026-12-26T00:00:00Z'), r = buildParlays(input({ now: late }));
    if (!r.ok) throw new Error(r.reason);
    expect(r.options.flatMap((o) => o.legs).every((l) => Date.parse(l.start) > late)).toBe(true);
  });
  it('says what is closest when nothing fits', () => {
    const far = buildParlays(input({ legs: 2, target: 5000 }));
    expect(far.ok).toBe(false); if (!far.ok) expect(far.closest!.dec).toBeGreaterThan(20);
    const few = buildParlays(input({ legs: 12, leagues: ['nfl'], to: Date.parse('2026-12-26T12:00:00Z') }));
    expect(few.ok).toBe(false); if (!few.ok) expect(few.maxLegs).toBe(4);
  });
  it('swap keeps the leg count and avoids the same game', () => {
    const r = buildParlays(input({})); if (!r.ok) throw new Error();
    const o = r.options[0], m = swapLeg(o.legs, 1, input({}), new Set(o.legs.map((l) => l.key)))!;
    expect(m.legs).toHaveLength(3); expect(m.legs[1].key).not.toBe(o.legs[1].key); expect(new Set(m.legs.map((l) => l.gameId)).size).toBe(3);
  });
});

describe('grading', () => {
  it('hit, miss and push', () => {
    expect(gradePick({ market: 'spread', side: 'away', line: 7 }, 27, 20)).toBe('push');
    expect(gradePick({ market: 'spread', side: 'away', line: 7.5 }, 27, 20)).toBe('hit');
    expect(gradePick({ market: 'total', side: 'under', line: 47.5 }, 27, 21)).toBe('miss');
  });
  it('parlays: one miss loses, pushes drop out', () => {
    expect(gradeParlay([{ dec: 2, grade: 'hit' }, { dec: 1.9, grade: 'push' }])).toEqual({ status: 'hit', payout: 2 });
    expect(gradeParlay([{ dec: 2, grade: null }, { dec: 1.9, grade: 'miss' }]).status).toBe('miss');
    expect(gradeParlay([{ dec: 2, grade: null }, { dec: 1.9, grade: 'hit' }]).status).toBe('open');
    expect(gradeParlay([{ dec: 2, grade: 'push' }]).status).toBe('push');
  });
  const t = (p: number) => ({ model: p, market: p, final: p, push: 0 });
  const e: LedgerEntry = { id: '1', league: 'nfl', season: 2026, start: '2026-12-25T18:00:00.000Z', home: { abbr: 'A', color: '', alt: '' }, away: { abbr: 'B', color: '', alt: '' }, madeAt: '', frozen: false, projHome: 24, projAway: 20, odds: { book: 'draftkings', asOf: '', source: 'ESPN', ml: null, spread: { line: -3, home: -110, away: -110 }, total: { line: 44.5, over: -110, under: -110 } }, ml: t(0.6), spread: t(0.45), total: t(0.55), result: null };
  it('grades the favoured side of each market', () => {
    const r = gradeEntry(e, 24, 21, 'x').result!;
    expect([r.winner, r.spread, r.total]).toEqual(['hit', 'push', 'hit']);
  });
  it('freezes at the start and never changes afterwards', () => {
    const start = Date.parse(e.start), other = { ...e, ml: t(0.9) };
    expect(recordPrediction(e, other, start - 1)!.ml.final).toBe(0.9);
    const f = recordPrediction(e, other, start + 1)!;
    expect(f.frozen).toBe(true); expect(f.ml.final).toBe(0.6);
    expect(recordPrediction(f, other, start + 9e6)).toBe(f);
    expect(recordPrediction(undefined, e, start + 1)).toBeUndefined();
    const g = gradeEntry(f, 1, 0, 'x'); expect(gradeEntry(g, 0, 1, 'y')).toBe(g);
  });
  it('reopens a postponed game that has not been played', () => {
    const f = { ...e, frozen: true }, moved = { ...e, start: '2026-12-28T18:00:00.000Z', ml: t(0.7) };
    expect(recordPrediction(f, moved, Date.parse(e.start) + 36e5)!.ml.final).toBe(0.7);
  });
});

describe('feeds', () => {
  it('reads real ESPN values', () => {
    const r = parseScoreboard({ events: events.nfl }, 'nfl');
    expect(r.games).toHaveLength(16);
    expect(r.odds.get('401873140')).toMatchObject({ ml: { home: 291, away: -364 }, spread: { line: 7, home: -107, away: -112 }, total: { line: 36.5 } });
  });
  it('treats an OFF price as missing, never as zero', () => {
    expect(parseScoreboard({ events: events.nba }, 'nba').odds.get('401910183')!.total).toBeNull();
    expect(american('OFF')).toBeNull(); expect(american('EVEN')).toBe(100); expect(american('+102')).toBe(102);
  });
  it('rejects a changed shape instead of guessing', () => { expect(() => parseScoreboard({}, 'nba')).toThrow(); expect(() => parseInjuries({})).toThrow(); expect(parseInjuries(injuries.nba).length).toBeGreaterThan(40); });
  it('parses The Odds API reference shape', () => {
    const r = parseOddsApi([{ commence_time: '2026-12-24T03:30:00Z', home_team: 'Los Angeles Clippers', away_team: 'Golden State Warriors', bookmakers: [{ key: 'fanduel', markets: [{ key: 'h2h', outcomes: [{ name: 'Golden State Warriors', price: -170 }, { name: 'Los Angeles Clippers', price: 143 }] }, { key: 'spreads', outcomes: [{ name: 'Golden State Warriors', price: -110, point: -4.5 }, { name: 'Los Angeles Clippers', price: -110, point: 4.5 }] }] }, { key: 'other' }] }], 'now');
    expect(r[0].books).toHaveLength(1); expect(r[0].books[0]).toMatchObject({ book: 'fanduel', ml: { home: 143, away: -170 }, spread: { line: 4.5 }, total: null });
    expect(matches(r[0], { home: 'LA Clippers', away: 'Golden State Warriors', start: '2026-12-24T03:30:00Z' })).toBe(true);
  });
  it('live clock to seconds left', () => {
    const g = cards()[3];
    expect(liveState({ ...g, status: 'live', homeScore: 50, awayScore: 48, period: 3, clockSecs: 100 })).toMatchObject({ secs: 820 });
    expect(liveState({ ...g, status: 'live', homeScore: 50, awayScore: 48, period: 5, clockSecs: 100 })).toMatchObject({ secs: 100, ot: true });
    expect(liveState(g)).toBeNull();
  });
});
