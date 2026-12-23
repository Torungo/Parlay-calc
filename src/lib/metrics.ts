import type { LedgerEntry, Grade, League } from './types';

export type PY = { p: number; y: 0 | 1 };
export const brier = (d: PY[]): number => d.reduce((s, x) => s + (x.p - x.y) ** 2, 0) / d.length;
export const logLoss = (d: PY[]): number => -d.reduce((s, x) => { const p = Math.min(0.999, Math.max(0.001, x.p)); return s + (x.y ? Math.log(p) : Math.log(1 - p)); }, 0) / d.length;

/** Calibration from the favoured side: every pick is stated as 50% or more, then grouped. */
export function calibration(d: PY[], width = 0.05, minN = 1): { p: number; hit: number; n: number }[] {
  const m = new Map<number, { p: number; y: number; n: number }>();
  for (const x of d) {
    const p = x.p >= 0.5 ? x.p : 1 - x.p, y = x.p >= 0.5 ? x.y : 1 - x.y;
    const k = Math.min(Math.floor((1 - 1e-9) / width), Math.floor(p / width + 1e-9));
    const b = m.get(k) ?? { p: 0, y: 0, n: 0 };
    b.p += p; b.y += y; b.n++;
    m.set(k, b);
  }
  return [...m.entries()].sort((a, b) => a[0] - b[0]).filter(([, b]) => b.n >= minN).map(([, b]) => ({ p: b.p / b.n, hit: b.y / b.n, n: b.n }));
}

export type Tally = { hit: number; miss: number; push: number };
export const tally = (g: (Grade | null | undefined)[]): Tally => ({ hit: g.filter((x) => x === 'hit').length, miss: g.filter((x) => x === 'miss').length, push: g.filter((x) => x === 'push').length });

/** Win probabilities paired with what happened, from frozen predictions only. */
export function pairs(entries: LedgerEntry[], market: 'ml' | 'spread' | 'total', which: 'model' | 'market' | 'final'): PY[] {
  const out: PY[] = [];
  for (const e of entries) {
    const r = e.result, t = e[market];
    if (!r || !t) continue;
    const p = t[which];
    if (p == null) continue;
    const v = market === 'ml' ? r.home - r.away : market === 'spread' ? r.home - r.away + (e.odds?.spread?.line ?? NaN) : r.home + r.away - (e.odds?.total?.line ?? NaN);
    if (!Number.isFinite(v) || v === 0) continue;
    out.push({ p, y: v > 0 ? 1 : 0 });
  }
  return out;
}

export type BtBlock = { label: string; seasons: string; n: number; model: { brier: number; logLoss: number }; market: { brier: number; logLoss: number } | null; final: { brier: number; logLoss: number } | null };
export type Backtest = Record<League, {
  tune: string; test: string; games: number;
  blocks: BtBlock[]; modelBins: { p: number; hit: number; n: number }[]; finalBins: { p: number; hit: number; n: number }[] | null;
  marginRmse: { model: number; market: number | null }; coin: { brier: number; logLoss: number }; coverage: number; weightCurve: { w: number; ll: number }[] | null;
  testWeights: { ml: number; spread: number; total: number } | null;
}>;
