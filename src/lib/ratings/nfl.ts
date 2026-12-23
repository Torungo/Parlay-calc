import { fitRidge, type Fit, type Obs } from './ridge';

export const NFL_TEAMS = ['ARI','ATL','BAL','BUF','CAR','CHI','CIN','CLE','DAL','DEN','DET','GB','HOU','IND','JAX','KC','LA','LAC','LV','MIA','MIN','NE','NO','NYG','NYJ','PHI','PIT','SEA','SF','TB','TEN','WAS'] as const;
const IDX = new Map<string, number>(NFL_TEAMS.map((t, i) => [t, i]));
const ALIAS: Record<string, string> = { OAK: 'LV', SD: 'LAC', STL: 'LA', LAR: 'LA', WSH: 'WAS' };
export const nflTeam = (t: string): string => ALIAS[t] ?? t;
export const nflIdx = (t: string): number => {
  const i = IDX.get(nflTeam(t));
  if (i == null) throw new Error(`Unknown NFL team ${t}`);
  return i;
};

export type NflGame = {
  id: string; season: number; week: number; date: string; type: string;
  home: string; away: string; hs: number | null; as: number | null;
  hqb: string; aqb: string; hqbName: string; aqbName: string;
  hrest: number | null; arest: number | null;
  spread: number | null; total: number | null; hml: number | null; aml: number | null;
  sho: number | null; sao: number | null; oo: number | null; uo: number | null;
  neutral: boolean; roof: string; temp: number | null; wind: number | null; espn: string;
  /** Offensive expected points added, from play-by-play. */
  hepa: number | null; aepa: number | null;
};
export type QbGame = { id: string; t: number; db: number; epa: number };

export const NFL_CFG = {
  // Tuned on 2015-2021 only; 2022 onward is the untouched test period.
  halfLife: 12, offseason: 9, lamOff: 5.5, lamDef: 8, epaShare: 0.5,
  qbHalf: 70, qbShrink: 170, qbPrior: -0.06, qbCoef: 27,
  restPt: 0.15, windPt: 0.3, tempPt: 0.08, mu: 22.6, hfa: 2.8, scale: 1.1,
};
export type NflCfg = typeof NFL_CFG;

/** Continuous week index so that last season is `offseason` extra weeks away. */
export const weekIndex = (season: number, week: number, off: number): number => season * (22 + off) + week;

/** Expected points added per dropback, recent games weighted more, pulled toward a backup-level prior. */
export class QbBook {
  private by = new Map<string, QbGame[]>();
  constructor(g: QbGame[]) {
    for (const q of g) {
      let a = this.by.get(q.id);
      if (!a) this.by.set(q.id, (a = []));
      a.push(q);
    }
  }
  value(id: string, now: number, c: NflCfg): number {
    let s = c.qbShrink * c.qbPrior, w = c.qbShrink;
    for (const g of this.by.get(id) ?? []) {
      if (g.t >= now) continue;
      const k = 0.5 ** ((now - g.t) / c.qbHalf);
      s += k * g.epa;
      w += k * g.db;
    }
    return s / w;
  }
}

export type NflModel = { fit: Fit; now: number; qb: QbBook; cfg: NflCfg };

export function buildNfl(games: NflGame[], qb: QbBook, season: number, week: number, c: NflCfg = NFL_CFG): NflModel {
  const now = weekIndex(season, week, c.offseason);
  const obs: Obs[] = [];
  const qv = new Map<string, number>();
  const q = (id: string) => { let v = qv.get(id); if (v == null) qv.set(id, (v = qb.value(id, now, c))); return v; };
  for (const g of games) {
    if (g.hs == null || g.as == null) continue;
    const t = weekIndex(g.season, g.week, c.offseason);
    if (t >= now || now - t > 70) continue;
    const w = 0.5 ** ((now - t) / c.halfLife);
    const hy = g.hepa == null ? g.hs : c.epaShare * (c.mu + g.hepa) + (1 - c.epaShare) * g.hs;
    const ay = g.aepa == null ? g.as : c.epaShare * (c.mu + g.aepa) + (1 - c.epaShare) * g.as;
    const h = nflIdx(g.home), a = nflIdx(g.away), n = g.neutral ? 0 : 0.5;
    obs.push({ off: h, def: a, home: n, y: hy - c.qbCoef * q(g.hqb), w }, { off: a, def: h, home: -n, y: ay - c.qbCoef * q(g.aqb), w });
  }
  return { fit: fitRidge(obs, 32, c.lamOff, c.lamDef, c.mu, c.hfa), now, qb, cfg: c };
}

/** Points lost on offence and given up on defence because of non-quarterback absences. */
export type InjPts = { off: number; def: number };
const NO_INJ: InjPts = { off: 0, def: 0 };
/**
 * Points per player listed Out or Doubtful. Measured by regressing prediction errors on injury reports, 2015-2026.
 * The skill-position effect held up in both the tuning and the test period; the others are smaller and less certain.
 */
const INJ_WEIGHT: Record<string, [number, number]> = {
  WR: [0.5, 0], RB: [0.5, 0], FB: [0.2, 0], TE: [0.5, 0],
  T: [0.3, 0], OT: [0.3, 0], G: [0.3, 0], C: [0.3, 0], OL: [0.3, 0],
  DE: [0, 0.1], DT: [0, 0.1], NT: [0, 0.1], DL: [0, 0.1], EDGE: [0, 0.1],
  LB: [0, 0.4], ILB: [0, 0.4], OLB: [0, 0.4], MLB: [0, 0.4],
  CB: [0, 0.3], S: [0, 0.3], FS: [0, 0.3], SS: [0, 0.3], DB: [0, 0.3],
};
export function injuryPoints(positions: string[]): InjPts {
  let off = 0, def = 0;
  for (const p of positions) { const w = INJ_WEIGHT[p]; if (w) { off += w[0]; def += w[1]; } }
  return { off: Math.min(off, 2.5), def: Math.min(def, 2.5) };
}

export type Factor = { label: string; pts: number };
export type NflPred = { home: number; away: number; league: number; factors: Factor[]; hqbValue: number; aqbValue: number };

export function weatherPoints(roof: string, temp: number | null, wind: number | null, precip = 0, c: NflCfg = NFL_CFG): number {
  if (roof === 'dome' || roof === 'closed') return 0;
  let p = 0;
  if (wind != null) p -= c.windPt * Math.max(0, wind - 9);
  if (temp != null) p -= c.tempPt * Math.max(0, 35 - temp);
  return p - precip;
}

/** Expected points for each team. Factors are home-margin points, so the explanation uses the real inputs. */
export function predictNfl(m: NflModel, g: Pick<NflGame, 'home' | 'away' | 'hqb' | 'aqb' | 'hrest' | 'arest' | 'neutral' | 'roof' | 'temp' | 'wind'> & { heavyPrecip?: boolean; hInj?: InjPts; aInj?: InjPts }): NflPred {
  const c = m.cfg, f = m.fit;
  const h = nflIdx(g.home), a = nflIdx(g.away);
  const vh = m.qb.value(g.hqb, m.now, c), va = m.qb.value(g.aqb, m.now, c);
  const hfa = g.neutral ? 0 : f.hfa / 2;
  const rest = c.restPt * Math.max(-7, Math.min(7, (g.hrest ?? 7) - (g.arest ?? 7)));
  const wx = weatherPoints(g.roof, g.temp, g.wind, g.heavyPrecip ? 2 : 0, c) / 2;
  const hi = g.hInj ?? NO_INJ, ai = g.aInj ?? NO_INJ;
  const league = f.mu;
  const dh = f.off[h] + f.def[a] + c.qbCoef * vh + hfa + rest / 2 - hi.off + ai.def;
  const da = f.off[a] + f.def[h] + c.qbCoef * va - hfa - rest / 2 - ai.off + hi.def;
  return {
    home: Math.max(3, league + c.scale * dh + wx),
    away: Math.max(3, league + c.scale * da + wx),
    league,
    hqbValue: vh, aqbValue: va,
    factors: [
      { label: 'Offense', pts: f.off[h] - f.off[a] },
      { label: 'Defense', pts: f.def[a] - f.def[h] },
      { label: 'Quarterback', pts: c.qbCoef * (vh - va) },
      { label: 'Home field', pts: 2 * hfa },
      { label: 'Rest', pts: rest },
      { label: 'Injuries', pts: ai.off + ai.def - hi.off - hi.def },
    ],
  };
}
