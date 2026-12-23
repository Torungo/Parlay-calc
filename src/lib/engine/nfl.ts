import { Rng } from '../rng';
import D from './nfl-drives.json';

export const SIMS = 100_000;

/** z = points above/below an average offence in this matchup (already includes the opposing defence, home field, etc.). */
export type NflInput = {
  zHome: number;
  zAway: number;
  /** Per-simulation uncertainty in each team's strength, in points. */
  sd: number;
  playoffs?: boolean;
  state?: NflState;
};
export type NflState = {
  home: number;
  away: number;
  /** Seconds left in regulation, or in the current overtime period when ot is true. */
  secs: number;
  ot?: boolean;
  poss?: 'home' | 'away' | null;
  yardsToEndzone?: number | null;
  down?: number | null;
  /** Team that kicks off the second half receiving, when known. */
  secondHalf?: 'home' | 'away' | null;
};

// Outcomes: 0 no score, 1 TD, 2 FG, 3 turnover, 4 defensive TD, 5 safety, 6 clock ran out
const PROBS = D.probs as number[][];
const DURS = D.durs as number[][][];
const Z10 = D.coef.z10 as number[], PTO = D.coef.pto as number[], U1 = D.coef.u as number[], U2 = D.coef.u2 as number[], DN = D.coef.down as number[];
const PTO_SHARE = 0.14;
const XP = 0.9503, TWO = 0.4785;

function ctx(q34: boolean, half: number, diff: number): number {
  if (!q34) return half > 300 ? 0 : half > 150 ? 1 : half > 75 ? 2 : half > 30 ? 3 : 4;
  if (half > 600) return 0;
  const db = diff <= -9 ? 0 : diff <= -4 ? 1 : diff <= -1 ? 2 : diff === 0 ? 3 : diff <= 3 ? 4 : diff <= 8 ? 5 : 6;
  const tb = half > 300 ? 0 : half > 120 ? 1 : half > 40 ? 2 : 3;
  return 5 + tb * 7 + db;
}

/** diff = lead after the touchdown, before the try. */
function wantsTwo(diff: number, left: number): number {
  if (left > 900) return 0.045;
  switch (diff) {
    case -2: return left < 600 ? 0.95 : 0.6;
    case -5: case -10: case -13: return 0.7;
    case -8: return 0.4;
    case 1: return 0.75;
    case 5: return 0.65;
    default: return 0.045;
  }
}

export function simulateNfl(inp: NflInput, seed: number, n = SIMS): { home: Uint8Array; away: Uint8Array } {
  const R = new Rng(seed);
  const H = new Uint8Array(n), A = new Uint8Array(n);
  const st = inp.state;
  const ptoYes = PTO.map((b) => Math.exp(b * (1 - PTO_SHARE)));
  const ptoNo = PTO.map((b) => Math.exp(-b * PTO_SHARE));
  // Field position of the drive already in progress in a live game
  let live: number[] | null = null;
  if (st?.poss && st.yardsToEndzone != null) {
    const u = Math.max(-0.35, Math.min(1, (72 - st.yardsToEndzone) / 72));
    live = Z10.map((_, k) => (k >= 1 && k <= 5 ? Math.exp(U1[k] * u + U2[k] * u * Math.abs(u) + DN[k] * ((st.down || 1) - 1)) : 1)).concat(1);
  }
  const e = [new Float64Array(7).fill(1), new Float64Array(7).fill(1)];
  const w = new Float64Array(7);
  const s = [0, 0];

  const afterTd = (t: number, left: number) => {
    s[t] += 6;
    const d = s[t] - s[1 - t];
    if (R.next() < wantsTwo(d, left)) { if (R.next() < TWO) s[t] += 2; }
    else if (R.next() < XP) s[t] += 1;
  };
  const draw = (c: number, t: number, f: ArrayLike<number>, extra: number[] | null): number => {
    const p = PROBS[c], m = e[t];
    let sum = 0;
    for (let k = 0; k < 7; k++) {
      let v = p[k] * m[k] * f[k];
      if (extra) v *= extra[k];
      w[k] = v;
      sum += v;
    }
    let r = R.next() * sum;
    for (let k = 0; k < 6; k++) { r -= w[k]; if (r < 0) return k; }
    return w[6] > 0 ? 6 : 0;
  };
  const F_NONE = ptoNo.concat(1), F_PTO = ptoYes.concat(1);

  for (let i = 0; i < n; i++) {
    for (let t = 0; t < 2; t++) {
      const z = ((t ? inp.zAway : inp.zHome) + inp.sd * R.normal()) / 10;
      for (let k = 1; k <= 5; k++) e[t][k] = Math.exp(Z10[k] * z);
    }
    s[0] = st?.home ?? 0;
    s[1] = st?.away ?? 0;
    const coin = st?.secondHalf ? (st.secondHalf === 'home' ? 1 : 0) : R.next() < 0.5 ? 0 : 1; // receives first
    let off = st?.poss ? (st.poss === 'home' ? 0 : 1) : coin;
    let T = st ? (st.ot ? 0 : st.secs) : 3600;
    let pto = false;
    let first = !!st?.poss;
    if (st && !st.poss && T <= 1800 && T > 0) off = T === 1800 ? 1 - coin : R.next() < 0.5 ? 0 : 1;

    while (T > 0) {
      const q34 = T <= 1800;
      const half = q34 ? T : T - 1800;
      const c = ctx(q34, half, s[off] - s[1 - off]);
      const o = draw(c, off, pto ? F_PTO : F_NONE, first ? live : null);
      let dur = DURS[c][o][(R.next() * 16) | 0];
      if (first && live) dur = (dur * (0.35 + 0.5 * R.next())) | 0;
      first = false;
      if (dur < 4) dur = 4;
      let left = o === 6 ? 0 : half - dur;
      if (left < 0) left = 0;
      const gameLeft = q34 ? left : left + 1800;
      let next = 1 - off;
      pto = false;
      if (o === 1) afterTd(off, gameLeft);
      else if (o === 2) s[off] += 3;
      else if (o === 3) pto = true;
      else if (o === 4) { afterTd(1 - off, gameLeft); next = off; }
      else if (o === 5) s[1 - off] += 2;
      if (left <= 0 && !q34) { T = 1800; off = 1 - coin; pto = false; }
      else { T = gameLeft; off = next; }
    }

    if (s[0] === s[1] || st?.ot) overtime();
    H[i] = s[0] > 255 ? 255 : s[0];
    A[i] = s[1] > 255 ? 255 : s[1];
  }
  return { home: H, away: A };

  /** Since 2025 both teams get the ball in regular-season overtime too; after that the next score wins. */
  function overtime() {
    let left = st?.ot ? st.secs : 600;
    let off = st?.ot && st.poss ? (st.poss === 'home' ? 0 : 1) : R.next() < 0.5 ? 0 : 1;
    // In a live overtime that is already level or past the first drive, treat it as next-score-wins.
    let drives = st?.ot && (s[0] !== s[1] || left < 420) ? 1 : 0;
    let guard = 0;
    while (guard++ < 40) {
      if (left <= 0) {
        if (!inp.playoffs) return;
        left = 900;
      }
      const diff = s[off] - s[1 - off];
      if (drives >= 2 && diff !== 0) return;
      const c = diff < 0 ? (diff <= -4 ? 13 : 14) : drives >= 2 ? (R.next() < 0.5 ? 15 : 0) : 0;
      const o = draw(c, off, F_NONE, null);
      left -= Math.max(20, DURS[0][o === 6 ? 0 : o][(R.next() * 16) | 0] * 0.72);
      if (o === 1) {
        if (drives === 0) afterTd(off, 3000);
        else {
          s[off] += 6;
          const d = s[off] - s[1 - off];
          if (d <= 0) {
            if (d === -2 || R.next() < 0.35) { if (R.next() < TWO) s[off] += 2; }
            else if (R.next() < XP) s[off] += 1;
          }
        }
      } else if (o === 2) s[off] += 3;
      else if (o === 4) { s[1 - off] += 6; return; }
      else if (o === 5) { s[1 - off] += 2; return; }
      drives++;
      if (drives >= 2 && s[0] !== s[1]) return;
      off = 1 - off;
    }
  }
}
