import { num, parseCsv } from '../csv';
import { NFL_CFG, nflTeam, weekIndex, type NflGame, type QbGame } from './nfl';

export function readNflGames(csv: string, from: number): NflGame[] {
  const rows = parseCsv(csv, ['game_id','season','game_type','week','gameday','away_team','away_score','home_team','home_score','location','espn','away_rest','home_rest','away_moneyline','home_moneyline','spread_line','away_spread_odds','home_spread_odds','total_line','under_odds','over_odds','roof','temp','wind','away_qb_id','home_qb_id','away_qb_name','home_qb_name'] as const);
  return rows.filter((r) => Number(r.season) >= from).map((r) => ({
    id: r.game_id, season: +r.season, week: +r.week, date: r.gameday, type: r.game_type,
    home: nflTeam(r.home_team), away: nflTeam(r.away_team), hs: num(r.home_score), as: num(r.away_score),
    hqb: r.home_qb_id, aqb: r.away_qb_id, hqbName: r.home_qb_name, aqbName: r.away_qb_name,
    hrest: num(r.home_rest), arest: num(r.away_rest),
    // nflverse: positive spread_line = home favoured. Stored here as the home handicap, like a sportsbook shows it.
    spread: num(r.spread_line) == null ? null : 0 - num(r.spread_line)!, total: num(r.total_line),
    hml: num(r.home_moneyline), aml: num(r.away_moneyline),
    sho: num(r.home_spread_odds), sao: num(r.away_spread_odds), oo: num(r.over_odds), uo: num(r.under_odds),
    neutral: r.location === 'Neutral', roof: r.roof, temp: num(r.temp), wind: num(r.wind), espn: r.espn, hepa: null, aepa: null,
  }));
}

export function addTeamEpa(games: NflGame[], csv: string): void {
  const by = new Map(games.map((g) => [g.id, g]));
  for (const r of parseCsv(csv, ['game_id', 'team', 'passing_epa', 'rushing_epa'] as const)) {
    const g = by.get(r.game_id);
    if (!g) continue;
    const e = (num(r.passing_epa) ?? 0) + (num(r.rushing_epa) ?? 0);
    if (nflTeam(r.team) === g.home) g.hepa = e;
    else g.aepa = e;
  }
}

export type QbRow = QbGame & { name: string; team: string };
export function readQbGames(csv: string): QbRow[] {
  return parseCsv(csv, ['player_id','player_display_name','position','season','week','team','attempts','sacks_suffered','carries','passing_epa','rushing_epa'] as const)
    .filter((r) => r.position === 'QB')
    .map((r) => ({
      id: r.player_id, name: r.player_display_name, team: nflTeam(r.team),
      t: weekIndex(+r.season, +r.week, NFL_CFG.offseason),
      db: (num(r.attempts) ?? 0) + (num(r.sacks_suffered) ?? 0) + 0.5 * (num(r.carries) ?? 0),
      epa: (num(r.passing_epa) ?? 0) + (num(r.rushing_epa) ?? 0),
    }))
    .filter((q) => q.db > 0);
}
