import { blendProb, devigTwoWay } from './odds';
import { noPush, probOf, reweight, summarize, toJoint, type Joint, type Selection, type Summary } from './engine/joint';
import { simulateNfl, SIMS, type NflState } from './engine/nfl';
import { simulateNba, type NbaState } from './engine/nba';
import type { BookOdds, LiveBase, Priced, Triple, Weights } from './types';

export const NFL_SD = 1.5;

/**
 * Turn expected points into engine settings. The drive engine is non-linear (clock, garbage time, overtime),
 * so the strength numbers are nudged until its average score equals the rating model's expected score.
 */
export function nflBase(home: number, away: number, playoffs = false): Extract<LiveBase, { league: 'nfl' }> {
  let zh = (home - 22.5) * 0.9, za = (away - 22.5) * 0.9;
  for (let i = 0; i < 3; i++) {
    const r = simulateNfl({ zHome: zh, zAway: za, sd: NFL_SD, playoffs }, 4242, 12000);
    let h = 0, a = 0;
    for (let k = 0; k < r.home.length; k++) { h += r.home[k]; a += r.away[k]; }
    zh += (home - h / r.home.length) * 0.9;
    za += (away - a / r.home.length) * 0.9;
  }
  return { league: 'nfl', zHome: zh, zAway: za, sd: NFL_SD, playoffs };
}

export function runSim(base: LiveBase, seed: number, state?: NflState | NbaState, n = SIMS): { joint: Joint; summary: Summary } {
  const r = base.league === 'nfl'
    ? simulateNfl({ ...base, state: state as NflState | undefined }, seed, n)
    : simulateNba({ ...base, state: state as NbaState | undefined }, seed, n);
  const joint = toJoint(r.home, r.away);
  return { joint, summary: summarize(joint) };
}

function triple(joint: Joint, sel: Selection, prices: [number, number] | null, w: number): Triple {
  const p = probOf(joint, sel);
  const model = noPush(p);
  const market = prices ? devigTwoWay(prices[0], prices[1])[0] : null;
  return { model, market, final: market == null ? model : blendProb(model, market, w), push: p.push };
}

/** Probabilities for the home side (moneyline, spread) and the over, for one sportsbook's lines. */
export function priceGame(joint: Joint, o: BookOdds | undefined, w: Weights): Priced {
  return {
    ml: triple(joint, { market: 'ml', side: 'home' }, o?.ml ? [o.ml.home, o.ml.away] : null, w.ml),
    spread: o?.spread ? triple(joint, { market: 'spread', side: 'home', line: o.spread.line }, [o.spread.home, o.spread.away], w.spread) : null,
    total: o?.total ? triple(joint, { market: 'total', side: 'over', line: o.total.line }, [o.total.over, o.total.under], w.total) : null,
  };
}

/** Saved simulations reweighted to the blended numbers, for same-game counts. */
export function blendedJoint(joint: Joint, p: Priced, o: BookOdds | undefined): Joint {
  const t: { sel: Selection; p: number }[] = [{ sel: { market: 'ml', side: 'home' }, p: p.ml.final }];
  if (p.spread && o?.spread) t.push({ sel: { market: 'spread', side: 'home', line: o.spread.line }, p: p.spread.final });
  if (p.total && o?.total) t.push({ sel: { market: 'total', side: 'over', line: o.total.line }, p: p.total.final });
  return reweight(joint, t);
}
