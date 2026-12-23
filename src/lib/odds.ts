/** Odds conversion and margin removal. Probabilities are 0..1. */
export function americanToDecimal(a: number): number {
  if (!Number.isFinite(a) || Math.abs(a) < 100) throw new Error(`Invalid American odds: ${a}`);
  return a > 0 ? 1 + a / 100 : 1 + 100 / -a;
}

export function decimalToAmerican(d: number): number {
  if (!(d > 1)) throw new Error(`Invalid decimal odds: ${d}`);
  return d >= 2 ? Math.round((d - 1) * 100) : Math.round(-100 / (d - 1));
}

export const impliedProb = (american: number): number => 1 / americanToDecimal(american);

/** Fair American odds for a probability; null when the event is (almost) certain or impossible. */
export function fairAmerican(p: number): number | null {
  if (!(p > 0.0005 && p < 0.9995)) return null;
  return decimalToAmerican(1 / p);
}

/**
 * Remove the sportsbook margin from a two-way price (power method).
 * Finds k with p1^k + p2^k = 1, which takes more margin off the longshot than plain scaling does.
 */
export function devigTwoWay(a1: number, a2: number): [number, number] {
  const q1 = impliedProb(a1), q2 = impliedProb(a2);
  let lo = 0.5, hi = 3;
  for (let i = 0; i < 60; i++) {
    const k = (lo + hi) / 2;
    if (q1 ** k + q2 ** k > 1) lo = k;
    else hi = k;
  }
  const k = (lo + hi) / 2;
  const p1 = q1 ** k, p2 = q2 ** k;
  return [p1 / (p1 + p2), p2 / (p1 + p2)];
}

export const logit = (p: number): number => {
  const q = Math.min(1 - 1e-6, Math.max(1e-6, p));
  return Math.log(q / (1 - q));
};
export const sigmoid = (x: number): number => 1 / (1 + Math.exp(-x));

/** Log-odds blend. w = weight on the market. */
export const blendProb = (model: number, market: number, w: number): number =>
  sigmoid(w * logit(market) + (1 - w) * logit(model));

export function fmtAmerican(a: number | null | undefined): string {
  if (a == null) return '–';
  return a > 0 ? `+${a}` : `\u2212${Math.abs(a)}`;
}
