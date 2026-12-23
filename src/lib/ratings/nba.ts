import { fitRidge, solveSpd, type Fit, type Obs } from './ridge';
import type { Factor } from './nfl';
import { NBA_NOISE } from '../engine/nba';

export type NbaTeamGame = { fga: number; orb: number; tov: number; fta: number };
export type NbaGame = {
  id: string; season: number; day: number; date: string; home: string; away: string;
  hs: number; as: number; poss: number; ot: number; neutral: boolean; hb2b: boolean; ab2b: boolean; hrest: number; arest: number;
  /** Player value missing for each side (points per game above a replacement). */
  hMiss: number; aMiss: number;
};
export const possessions = (t: NbaTeamGame): number => t.fga - t.orb + t.tov + 0.44 * t.fta;

export const NBA_CFG = {
  // Tuned on 2022-23 and 2023-24 only; later seasons are the untouched test period.
  halfLife: 45, offseason: 70, lamOff: 4, lamDef: 5, lamPace: 1.5,
  missPt: 0.25, missDef: 0.1, b2b: 1.6, restPt: 0.25, ppp: 114.5, hfa: 4.4, pace: 100, scale: 1,
};
export type NbaCfg = typeof NBA_CFG;

export type NbaModel = { teams: Map<string, number>; fit: Fit; pace: Float64Array; paceMu: number; day: number; cfg: NbaCfg };

/** Days since 2000-01-01. */
export const dayNum = (iso: string): number => Math.floor(Date.parse(iso.slice(0, 10) + 'T00:00:00Z') / 864e5) - 10957;

export function buildNba(games: NbaGame[], season: number, day: number, c: NbaCfg = NBA_CFG): NbaModel {
  const teams = new Map<string, number>();
  const idx = (t: string) => { let i = teams.get(t); if (i == null) teams.set(t, (i = teams.size)); return i; };
  const obs: Obs[] = [];
  const pg: { h: number; a: number; y: number; w: number }[] = [];
  for (const g of games) {
    if (g.day >= day) continue;
    // Summer gap counts as `offseason` days so last season fades but still anchors October.
    const age = day - g.day - (season - g.season) * (170 - c.offseason);
    if (age > 260 || season - g.season > 1) continue;
    const w = 0.5 ** (Math.max(0, age) / c.halfLife);
    const h = idx(g.home), a = idx(g.away), n = g.neutral ? 0 : 0.5;
    const reg = 48 / (48 + 5 * g.ot);
    const k = 100 / g.poss;
    const hy = g.hs * k + (c.missPt * g.hMiss - c.missDef * g.aMiss) * k + (g.hb2b ? c.b2b / 2 : 0) - (g.ab2b ? c.b2b / 2 : 0);
    const ay = g.as * k + (c.missPt * g.aMiss - c.missDef * g.hMiss) * k + (g.ab2b ? c.b2b / 2 : 0) - (g.hb2b ? c.b2b / 2 : 0);
    obs.push({ off: h, def: a, home: n, y: hy, w }, { off: a, def: h, home: -n, y: ay, w });
    pg.push({ h, a, y: g.poss * reg, w });
  }
  for (let i = teams.size; i < 30; i++) teams.set(`?${i}`, i);
  const T = teams.size;
  const fit = fitRidge(obs, T, c.lamOff, c.lamDef, c.ppp, c.hfa / 2);
  const m = T + 1, A = new Float64Array(m * m), b = new Float64Array(m);
  A[0] = 2; b[0] = 2 * c.pace;
  for (let i = 1; i < m; i++) A[i * m + i] = c.lamPace;
  for (const p of pg) {
    const v = [0, p.h + 1, p.a + 1];
    for (const i of v) { b[i] += p.w * p.y; for (const j of v) A[i * m + j] += p.w; }
  }
  const x = solveSpd(A, b, m);
  return { teams, fit, pace: x.slice(1), paceMu: x[0], day, cfg: c };
}

export type NbaPred = { home: number; away: number; pace: number; pppHome: number; pppAway: number; leaguePpp: number; factors: Factor[] };

export function predictNba(m: NbaModel, g: Pick<NbaGame, 'home' | 'away' | 'neutral' | 'hb2b' | 'ab2b' | 'hrest' | 'arest' | 'hMiss' | 'aMiss'>): NbaPred {
  const c = m.cfg, f = m.fit;
  const h = m.teams.get(g.home), a = m.teams.get(g.away);
  if (h == null || a == null) throw new Error(`No NBA history for ${h == null ? g.home : g.away}`);
  const pace = m.paceMu + m.pace[h] + m.pace[a];
  const k = pace / 100;
  const hfa = g.neutral ? 0 : f.hfa / 2;
  const b2b = ((g.ab2b ? 1 : 0) - (g.hb2b ? 1 : 0)) * c.b2b;
  const rest = c.restPt * Math.max(-3, Math.min(3, g.hrest - g.arest));
  const s = c.scale;
  const eh = f.mu + s * (f.off[h] + f.def[a] + hfa + b2b / 2 + rest / 2 - (c.missPt * g.hMiss - c.missDef * g.aMiss) / k);
  const ea = f.mu + s * (f.off[a] + f.def[h] - hfa - b2b / 2 - rest / 2 - (c.missPt * g.aMiss - c.missDef * g.hMiss) / k);
  return {
    home: eh * k, away: ea * k, pace, pppHome: eh / 100, pppAway: ea / 100, leaguePpp: f.mu / 100,
    factors: [
      { label: 'Offense', pts: k * (f.off[h] - f.off[a]) },
      { label: 'Defense', pts: k * (f.def[a] - f.def[h]) },
      { label: 'Home court', pts: 2 * k * hfa },
      { label: 'Rest', pts: k * (rest + b2b) },
      { label: 'Injuries', pts: (c.missPt + c.missDef) * (g.aMiss - g.hMiss) },
    ],
  };
}
export { NBA_NOISE };
