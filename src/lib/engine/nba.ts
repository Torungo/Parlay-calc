import { Rng } from '../rng';

export type NbaInput = {
  /** Possessions per team per 48 minutes. */
  pace: number;
  /** Points per possession against this opponent. */
  pppHome: number;
  pppAway: number;
  playoffs?: boolean;
  state?: NbaState;
  noise?: Partial<NbaNoise>;
};
export type NbaState = {
  home: number;
  away: number;
  /** Seconds left in regulation, or in the current overtime when ot is true. */
  secs: number;
  ot?: boolean;
  poss?: 'home' | 'away' | null;
};
export type NbaNoise = {
  /** Uncertainty in each team's true strength tonight, points per 48. */
  strength: number;
  /** Shot-making luck per team over 48 minutes, points. */
  shooting: number;
  /** Shared scoring environment (both teams up or down together), points per team. */
  shared: number;
  /** Pace swing, possessions per 48. */
  pace: number;
};
export const NBA_NOISE: NbaNoise = { strength: 4.5, shooting: 8.2, shared: 5.0, pace: 3.4 };
const END = 120;
/** Chance the trailing defence fouls on a given late possession, by deficit. */
const FOUL = [0, 1, 1, 1, 1, 1, 0.85, 0.65, 0.45, 0.25, 0.1, 0];

export function simulateNba(inp: NbaInput, seed: number, n = 100_000): { home: Uint8Array; away: Uint8Array } {
  const R = new Rng(seed);
  const N = { ...NBA_NOISE, ...inp.noise };
  const H = new Uint8Array(n), A = new Uint8Array(n);
  const st = inp.state;
  const s = [0, 0];
  const ppp = [inp.pppHome, inp.pppAway];

  for (let i = 0; i < n; i++) {
    s[0] = st?.home ?? 0;
    s[1] = st?.away ?? 0;
    const pace = Math.max(80, inp.pace + N.pace * R.normal());
    const env = N.shared * R.normal();
    // points per 48 for each team in this run
    // (0.65 offsets the extra free throws that the late-game fouling phase adds on average)
    const r0 = pace * ppp[0] - 0.65 + env + N.strength * R.normal();
    const r1 = pace * ppp[1] - 0.65 + env + N.strength * R.normal();

    const bulk = (secs: number) => {
      const f = secs / 2880, q = Math.sqrt(f) * N.shooting;
      s[0] += Math.max(0, Math.round(r0 * f + q * R.normal()));
      s[1] += Math.max(0, Math.round(r1 * f + q * R.normal()));
    };
    const finish = (secs: number, poss: number) => {
      if (Math.abs(s[0] - s[1]) > 14) { bulk(secs); if (s[0] === s[1]) s[r0 > r1 ? 0 : 1]++; return; }
      endgame(secs, poss, r0 / pace, r1 / pace);
    };

    let left = st ? st.secs : 2880;
    let poss = st?.poss ? (st.poss === 'home' ? 0 : 1) : R.next() < 0.5 ? 0 : 1;
    if (left > END) { bulk(left - END); left = END; if (left !== st?.secs) poss = R.next() < 0.5 ? 0 : 1; }
    if (left > 0) finish(left, poss);
    let ot = 0;
    while (s[0] === s[1] && ot++ < 8) {
      bulk(300 - END);
      finish(END, R.next() < 0.5 ? 0 : 1);
    }
    if (s[0] === s[1]) s[R.next() < 0.5 ? 0 : 1]++;
    H[i] = s[0] > 255 ? 255 : s[0];
    A[i] = s[1] > 255 ? 255 : s[1];
  }
  return { home: H, away: A };

  /** Last two minutes, possession by possession, with intentional fouls by the trailing team. */
  function endgame(left: number, off: number, e0: number, e1: number) {
    const e = [e0, e1];
    let guard = 0;
    while (left > 0 && guard++ < 60) {
      const lead = s[off] - s[1 - off];
      // Trailing teams foul less and less as the deficit grows, then concede.
      const fouls = lead > 0 && left > 1 && left < (lead <= 3 ? 24 : lead <= 6 ? 34 : 42) && (lead <= 5 || R.next() < FOUL[Math.min(lead, 11)]);
      if (fouls) {
        left -= 2 + 4 * R.next();
        if (R.next() < 0.78) s[off]++;
        if (R.next() < 0.78) s[off]++;
      } else {
        let use = 6 + 16 * R.next();
        if (lead < 0 && left < 45) use = 4 + 6 * R.next();
        else if (lead === 0 && left < 26) use = left - 1.5 * R.next(); // holds for the last shot
        else if (lead > 0 && left < 24) { return; }
        else if (lead > 0) use = 12 + 11 * R.next();
        if (use > left) {
          // rushed attempt at the horn
          const p = R.next();
          if (lead <= -3) { if (p < 0.17) s[off] += 3; }
          else if (lead <= 0 && p < 0.3) s[off] += 2;
          return;
        }
        left -= use;
        const k = e[off] / 1.14;
        const u = R.next();
        const three = lead <= -3 && left < 30 ? 0.27 : 0.125 * k;
        const two = lead <= -3 && left < 30 ? 0.18 : 0.345 * k;
        const one = 0.07;
        if (u < three) s[off] += 3;
        else if (u < three + two) s[off] += 2;
        else if (u < three + two + one) s[off] += 1;
      }
      off = 1 - off;
    }
  }
}
