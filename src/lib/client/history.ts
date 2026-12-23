/** Win probability over a game: replay ESPN's play list through this site's own engine at regular checkpoints. */
import { fetchSummary } from '../adapters/espn';
import type { GameCard } from '../types';
import { liveState } from './live';

export type Checkpoint = { t: number; label: string; home: number; away: number; game: GameCard };

/* eslint-disable @typescript-eslint/no-explicit-any */
export async function checkpoints(g: GameCard): Promise<Checkpoint[]> {
  const d = await fetchSummary(g.league, g.id);
  const plays: any[] = g.league === 'nba' ? d.plays ?? []
    : [...(d.drives?.previous ?? []), ...(d.drives?.current ? [d.drives.current] : [])].flatMap((x: any) => (x.plays ?? []).map((p: any) => ({ ...p, off: String(x.team?.id ?? '') })));
  const len = g.league === 'nba' ? 720 : 900, ot = g.league === 'nba' ? 300 : 600, step = g.league === 'nba' ? 150 : 200;
  const out: Checkpoint[] = [];
  let next = 0;
  for (const p of plays) {
    const per = p.period?.number, m = /^(\d+):(\d+)/.exec(p.clock?.displayValue ?? ''), s = m ? +m[1] * 60 + +m[2] : parseFloat(p.clock?.displayValue ?? '');
    if (!per || !Number.isFinite(s) || p.homeScore == null || p.awayScore == null) continue;
    const t = per <= 4 ? per * len - s : 4 * len + (per - 4) * ot - s;
    if (t < next) continue;
    next = Math.floor(t / step) * step + step;
    out.push({
      t, label: `${per > 4 ? 'OT' : `Q${per}`} ${p.clock.displayValue}`, home: p.homeScore, away: p.awayScore,
      game: { ...g, status: 'live', period: per, clockSecs: s, homeScore: p.homeScore, awayScore: p.awayScore, possession: p.off ? (p.off === g.home.id ? 'home' : p.off === g.away.id ? 'away' : null) : null, yardsToEndzone: null, down: null },
    });
  }
  return out.filter((c) => liveState(c.game));
}
