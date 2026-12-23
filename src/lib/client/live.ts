import type { NbaState } from '../engine/nba';
import type { NflState } from '../engine/nfl';
import { hashSeed } from '../rng';
import type { Game, GameCard } from '../types';

/** Turn a live scoreboard row into the state the engine restarts from. Null when the clock is not usable. */
export function liveState(g: Game): NflState | NbaState | null {
  if (g.status !== 'live' || g.homeScore == null || g.awayScore == null || !g.period) return null;
  const score = { home: g.homeScore, away: g.awayScore };
  if (g.league === 'nba') {
    if (g.period > 4) return { ...score, secs: Math.min(300, g.clockSecs), ot: true };
    return { ...score, secs: (4 - g.period) * 720 + Math.min(720, g.clockSecs) };
  }
  const s = { ...score, poss: g.possession ?? null, yardsToEndzone: g.yardsToEndzone ?? null, down: g.down ?? null };
  if (g.period > 4) return { ...s, secs: Math.min(900, g.clockSecs), ot: true };
  return { ...s, secs: (4 - g.period) * 900 + Math.min(900, g.clockSecs) };
}

/** Same game state, same seed, same numbers for every visitor. */
export const liveSeed = (g: GameCard, s: NflState | NbaState): number => hashSeed(`${g.sim?.seed}:${JSON.stringify(s)}`);
