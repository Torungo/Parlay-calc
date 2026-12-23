/**
 * Every simulated final score of a game, stored as [home, away, count] triples.
 * Nothing is lost compared with 100,000 separate rows, because runs with the same score are interchangeable.
 */
export type Joint = { n: number; cells: number[] };

export function toJoint(home: Uint8Array, away: Uint8Array): Joint {
  const m = new Uint32Array(65536);
  for (let i = 0; i < home.length; i++) m[(home[i] << 8) | away[i]]++;
  const cells: number[] = [];
  for (let k = 0; k < 65536; k++) if (m[k]) cells.push(k >> 8, k & 255, m[k]);
  return { n: home.length, cells };
}

export type Pick3 = { win: number; push: number; lose: number };

export type Side = 'home' | 'away' | 'over' | 'under';
export type Market = 'ml' | 'spread' | 'total';
/** line: for spread it is the handicap added to the picked side; for totals the total. */
export type Selection = { market: Market; side: Side; line?: number };

/** +1 win, 0 push, -1 loss. */
export function settle(sel: Selection, home: number, away: number): 1 | 0 | -1 {
  let d: number;
  if (sel.market === 'ml') d = sel.side === 'home' ? home - away : away - home;
  else if (sel.market === 'spread') {
    if (sel.line == null) throw new Error('Spread pick needs a line');
    d = (sel.side === 'home' ? home - away : away - home) + sel.line;
  } else {
    if (sel.line == null) throw new Error('Total pick needs a line');
    d = sel.side === 'over' ? home + away - sel.line : sel.line - home - away;
  }
  return d > 0 ? 1 : d < 0 ? -1 : 0;
}

export function probOf(j: Joint, sel: Selection): Pick3 {
  let w = 0, p = 0;
  const c = j.cells;
  for (let i = 0; i < c.length; i += 3) {
    const r = settle(sel, c[i], c[i + 1]);
    if (r > 0) w += c[i + 2];
    else if (r === 0) p += c[i + 2];
  }
  return { win: w / j.n, push: p / j.n, lose: (j.n - w - p) / j.n };
}

/** Win probability once pushes are removed (a push voids the leg). */
export const noPush = (p: Pick3): number => (p.win + p.lose > 0 ? p.win / (p.win + p.lose) : 0.5);

/** Share of simulated games in which every selection wins, given that none of them pushes. */
export function jointHit(j: Joint, sels: Selection[]): number {
  let all = 0, live = 0;
  const c = j.cells;
  for (let i = 0; i < c.length; i += 3) {
    let ok = true, push = false;
    for (const s of sels) {
      const r = settle(s, c[i], c[i + 1]);
      if (r === 0) { push = true; break; }
      if (r < 0) ok = false;
    }
    if (push) continue;
    live += c[i + 2];
    if (ok) all += c[i + 2];
  }
  return live ? all / live : 0;
}

/**
 * Reweight the saved simulations so that each listed selection hits at its target rate
 * (iterative proportional fitting). Used so same-game counts agree with the blended single-pick numbers.
 */
export function reweight(j: Joint, targets: { sel: Selection; p: number }[]): Joint {
  const c = j.cells.slice();
  for (let it = 0; it < 25; it++) {
    for (const t of targets) {
      let w = 0, l = 0;
      for (let i = 0; i < c.length; i += 3) {
        const r = settle(t.sel, c[i], c[i + 1]);
        if (r > 0) w += c[i + 2];
        else if (r < 0) l += c[i + 2];
      }
      if (!w || !l) continue;
      const fw = (t.p * (w + l)) / w, fl = ((1 - t.p) * (w + l)) / l;
      for (let i = 0; i < c.length; i += 3) {
        const r = settle(t.sel, c[i], c[i + 1]);
        if (r > 0) c[i + 2] *= fw;
        else if (r < 0) c[i + 2] *= fl;
      }
    }
  }
  let n = 0;
  for (let i = 0; i < c.length; i += 3) n += c[i + 2];
  return { n, cells: c };
}

export type Dist = { lo: number; hi: number; counts: number[] };
export type Summary = {
  n: number;
  homeWin: number;
  awayWin: number;
  tie: number;
  meanHome: number;
  meanAway: number;
  medHome: number;
  medAway: number;
  range: { home: [number, number]; away: [number, number]; margin: [number, number]; total: [number, number] };
  medMargin: number;
  medTotal: number;
  topMargins: { margin: number; p: number }[];
  margin: Dist;
  total: Dist;
};

function quantile(h: Map<number, number>, n: number, q: number): number {
  let s = 0;
  const ks = [...h.keys()].sort((a, b) => a - b);
  for (const k of ks) {
    s += h.get(k)!;
    if (s >= q * n) return k;
  }
  return ks[ks.length - 1] ?? 0;
}
const toDist = (h: Map<number, number>): Dist => {
  const ks = [...h.keys()];
  const lo = Math.min(...ks), hi = Math.max(...ks);
  const counts = new Array(hi - lo + 1).fill(0);
  for (const [k, v] of h) counts[k - lo] = v;
  return { lo, hi, counts };
};

export function summarize(j: Joint): Summary {
  const H = new Map<number, number>(), A = new Map<number, number>(), M = new Map<number, number>(), T = new Map<number, number>();
  const add = (m: Map<number, number>, k: number, v: number) => m.set(k, (m.get(k) ?? 0) + v);
  let hw = 0, aw = 0, sh = 0, sa = 0;
  const c = j.cells, n = j.n;
  for (let i = 0; i < c.length; i += 3) {
    const h = c[i], a = c[i + 1], k = c[i + 2];
    if (h > a) hw += k;
    else if (a > h) aw += k;
    sh += h * k;
    sa += a * k;
    add(H, h, k); add(A, a, k); add(M, h - a, k); add(T, h + a, k);
  }
  const r = (m: Map<number, number>): [number, number] => [quantile(m, n, 0.1), quantile(m, n, 0.9)];
  return {
    n,
    homeWin: hw / n,
    awayWin: aw / n,
    tie: (n - hw - aw) / n,
    meanHome: sh / n,
    meanAway: sa / n,
    medHome: quantile(H, n, 0.5),
    medAway: quantile(A, n, 0.5),
    range: { home: r(H), away: r(A), margin: r(M), total: r(T) },
    medMargin: quantile(M, n, 0.5),
    medTotal: quantile(T, n, 0.5),
    topMargins: [...M.entries()].sort((a, b) => b[1] - a[1]).slice(0, 5).map(([margin, k]) => ({ margin, p: k / n })),
    margin: toDist(M),
    total: toDist(T),
  };
}
