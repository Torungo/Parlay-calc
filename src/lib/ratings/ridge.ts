/** Solve A x = b for symmetric positive-definite A (Cholesky). A is n*n row-major and is overwritten. */
export function solveSpd(A: Float64Array, b: Float64Array, n: number): Float64Array {
  for (let j = 0; j < n; j++) {
    for (let k = 0; k < j; k++) {
      const v = A[j * n + k];
      if (v) for (let i = j; i < n; i++) A[i * n + j] -= A[i * n + k] * v;
    }
    const d = Math.sqrt(A[j * n + j]);
    for (let i = j; i < n; i++) A[i * n + j] /= d;
  }
  const x = Float64Array.from(b);
  for (let i = 0; i < n; i++) { for (let k = 0; k < i; k++) x[i] -= A[i * n + k] * x[k]; x[i] /= A[i * n + i]; }
  for (let i = n - 1; i >= 0; i--) { for (let k = i + 1; k < n; k++) x[i] -= A[k * n + i] * x[k]; x[i] /= A[i * n + i]; }
  return x;
}

export type Obs = { off: number; def: number; home: number; y: number; w: number };
export type Fit = { mu: number; hfa: number; off: Float64Array; def: Float64Array };

/**
 * y = mu + hfa*home + off[team] + def[opponent]. home is +0.5, -0.5 or 0 (neutral).
 * The ridge penalty is what pulls ratings toward the league average when there is little recent data.
 */
export function fitRidge(obs: Obs[], teams: number, lamOff: number, lamDef: number, priorMu: number, priorHfa: number): Fit {
  const n = 2 + 2 * teams;
  const A = new Float64Array(n * n), b = new Float64Array(n);
  const add = (i: number, j: number, v: number) => { A[i * n + j] += v; if (i !== j) A[j * n + i] += v; };
  for (const o of obs) {
    const a = 2 + o.off, d = 2 + teams + o.def, w = o.w, y = o.y;
    add(0, 0, w); add(0, 1, w * o.home); add(0, a, w); add(0, d, w);
    add(1, 1, w * o.home * o.home); add(1, a, w * o.home); add(1, d, w * o.home);
    add(a, a, w); add(a, d, w); add(d, d, w);
    b[0] += w * y; b[1] += w * o.home * y; b[a] += w * y; b[d] += w * y;
  }
  A[0] += 2; b[0] += 2 * priorMu;
  A[n + 1] += 40; b[1] += 40 * priorHfa;
  for (let t = 0; t < teams; t++) { A[(2 + t) * n + 2 + t] += lamOff; A[(2 + teams + t) * n + 2 + teams + t] += lamDef; }
  const x = solveSpd(A, b, n);
  return { mu: x[0], hfa: x[1], off: x.slice(2, 2 + teams), def: x.slice(2 + teams) };
}
