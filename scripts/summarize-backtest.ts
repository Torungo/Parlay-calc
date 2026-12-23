/** Turns raw backtest rows into src/data/backtest.json and src/data/weights.json. Usage: tsx scripts/summarize-backtest.ts nfl.json nba.json */
import { readFileSync, writeFileSync } from 'node:fs';
import { brier, calibration, logLoss, type Backtest, type BtBlock, type PY } from '../src/lib/metrics';
import { blendProb } from '../src/lib/odds';
import type { Row } from './backtest-types';

const nfl = JSON.parse(readFileSync(process.argv[2], 'utf8')) as Row[], nba = JSON.parse(readFileSync(process.argv[3], 'utf8')) as Row[];
type M = 'ml' | 'spread' | 'total';
const pick = (r: Row, m: M): { p: number; k: number; y: 0 | 1 } | null => {
  const [p, k, v] = m === 'ml' ? [r.p, r.mk, r.m] : m === 'spread' ? [r.cov, r.mcov, r.m + (r.line ?? NaN)] : [r.over, r.mover, r.t - (r.tot ?? NaN)];
  return p == null || k == null || !v || Number.isNaN(v) ? null : { p, k, y: v > 0 ? 1 : 0 };
};
const rd = (x: number) => Math.round(x * 1e4) / 1e4;
const sc = (d: PY[]) => ({ brier: rd(brier(d)), logLoss: rd(logLoss(d)) });
const rows = (l: Row[], a: number, b: number, m: M) => l.filter((r) => r.season >= a && r.season <= b).map((r) => pick(r, m)).filter((x) => x != null);
/** Test scores use weights chosen on the tuning seasons only. The live site then uses weights re-chosen on every season. */
function choose(m: M, to = 2021) {
  const d = rows(nfl, 2015, to, m), curve = [];
  for (let i = 0; i <= 20; i++) curve.push({ w: i / 20, ll: rd(logLoss(d.map((x) => ({ p: blendProb(x.p, x.k, i / 20), y: x.y })))) });
  return { w: curve.reduce((a, b) => (b.ll < a.ll ? b : a)).w, curve };
}
const W = { ml: choose('ml'), spread: choose('spread'), total: choose('total') };
const w = { ml: W.ml.w, spread: W.spread.w, total: W.total.w };
const live = { ml: choose('ml', 2026).w, spread: choose('spread', 2026).w, total: choose('total', 2026).w };
console.log('test weights', w, 'live weights', live);
const NAMES: Record<M, string> = { ml: 'Winner', spread: 'Against the spread', total: 'Over/under' };
const block = (m: M): BtBlock => {
  const d = rows(nfl, 2022, 2026, m);
  return { label: NAMES[m], seasons: '2022 to 2026', n: d.length, model: sc(d), market: sc(d.map((x) => ({ p: x.k, y: x.y }))), final: sc(d.map((x) => ({ p: blendProb(x.p, x.k, w[m]), y: x.y }))) };
};
const rmse = (v: number[]) => rd(Math.sqrt(v.reduce((s, x) => s + x * x, 0) / v.length));
const nt = nfl.filter((r) => r.season >= 2022), bt = nba.filter((r) => r.season >= 2025);
const nd = rows(nfl, 2022, 2026, 'ml'), bd: PY[] = bt.filter((r) => r.m).map((r) => ({ p: r.p, y: r.m > 0 ? 1 : 0 }));
const homeRate = (d: PY[], t: PY[]) => { const p = d.reduce((s, x) => s + x.y, 0) / d.length; return sc(t.map((x) => ({ p, y: x.y }))); };
const btTune: PY[] = nba.filter((r) => r.season < 2025).map((r) => ({ p: r.p, y: r.m > 0 ? 1 : 0 }));
const out: Backtest = {
  nfl: { tune: '2015 to 2021', test: '2022 to 2026', games: nt.length, blocks: [block('ml'), block('spread'), block('total')], modelBins: calibration(nd, 0.05, 15), finalBins: calibration(nd.map((x) => ({ p: blendProb(x.p, x.k, w.ml), y: x.y })), 0.05, 15),
    marginRmse: { model: rmse(nt.map((r) => r.m - r.pm)), market: rmse(nt.map((r) => r.m + r.line!)) }, coin: homeRate(rows(nfl, 2015, 2021, 'ml'), nd), coverage: rd(nt.filter((r) => r.m >= r.lo && r.m <= r.hi).length / nt.length), weightCurve: W.ml.curve, testWeights: w },
  nba: { tune: '2022-23 and 2023-24', test: '2024-25 to 21 Dec 2026', games: bt.length, blocks: [{ label: 'Winner', seasons: '2024-25 on', n: bd.length, model: sc(bd), market: null, final: null }], modelBins: calibration(bd, 0.05, 15), finalBins: null,
    marginRmse: { model: rmse(bt.map((r) => r.m - r.pm)), market: null }, coin: homeRate(btTune, bd), coverage: rd(bt.filter((r) => r.m >= r.lo && r.m <= r.hi).length / bt.length), weightCurve: null, testWeights: null },
};
writeFileSync('src/data/backtest.json', JSON.stringify(out, null, 1));
writeFileSync('src/data/weights.json', JSON.stringify({ nfl: live, nba: live }));
console.log(JSON.stringify(out, null, 1));
