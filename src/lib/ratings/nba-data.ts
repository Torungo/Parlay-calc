import { num, parseCsv } from '../csv';
import { dayNum, possessions, type NbaGame } from './nba';

/** ESPN box scores in bulk (sportsdataverse mirror) or built from ESPN summaries: one row per player per game. */
export type PlayerGame = { game: string; day: number; season: number; pid: string; name: string; team: string; min: number; gs: number };

export function readPlayers(csv: string): PlayerGame[] {
  const n = (s: string) => num(s) ?? 0;
  return parseCsv(csv, ['game_id','season','game_date','athlete_id','athlete_display_name','team_abbreviation','minutes','field_goals_made','field_goals_attempted','free_throws_made','free_throws_attempted','offensive_rebounds','defensive_rebounds','assists','steals','blocks','turnovers','fouls','points'] as const)
    .filter((r) => n(r.minutes) > 0)
    .map((r) => ({
      game: r.game_id, season: +r.season, day: dayNum(r.game_date), pid: r.athlete_id, name: r.athlete_display_name, team: r.team_abbreviation, min: n(r.minutes),
      gs: gameScore({ pts: n(r.points), fgm: n(r.field_goals_made), fga: n(r.field_goals_attempted), ftm: n(r.free_throws_made), fta: n(r.free_throws_attempted), orb: n(r.offensive_rebounds), drb: n(r.defensive_rebounds), ast: n(r.assists), stl: n(r.steals), blk: n(r.blocks), tov: n(r.turnovers), pf: n(r.fouls) }),
    }));
}
/** Hollinger's Game Score: a box-score summary of one player's night. */
export const gameScore = (p: { pts: number; fgm: number; fga: number; ftm: number; fta: number; orb: number; drb: number; ast: number; stl: number; blk: number; tov: number; pf: number }): number =>
  p.pts + 0.4 * p.fgm - 0.7 * p.fga - 0.4 * (p.fta - p.ftm) + 0.7 * p.orb + 0.3 * p.drb + p.stl + 0.7 * p.ast + 0.7 * p.blk - 0.4 * p.pf - p.tov;

const REPL_PER_MIN = 0.3; // a typical end-of-bench player
type Track = { name: string; team: string; season: number; min: number; val: number; last: number; games: number };

/** Running estimate of each player's value above a bench replacement, in Game Score points per game. */
export class PlayerBook {
  players = new Map<string, Track>();
  private rosters = new Map<string, Set<string>>();
  update(p: PlayerGame): void {
    let t = this.players.get(p.pid);
    const v = p.gs - REPL_PER_MIN * p.min;
    if (!t) this.players.set(p.pid, (t = { name: p.name, team: p.team, season: p.season, min: p.min, val: v * 0.5, last: p.day, games: 0 }));
    if (t.season !== p.season) t.games = Math.min(t.games, 5);
    const a = Math.max(0.07, 1 / (t.games + 2));
    t.min += a * (p.min - t.min);
    t.val += a * (v - t.val);
    if (t.team !== p.team) this.rosters.get(t.team)?.delete(p.pid);
    t.team = p.team; t.season = p.season; t.last = p.day; t.games++;
    let r = this.rosters.get(p.team);
    if (!r) this.rosters.set(p.team, (r = new Set()));
    r.add(p.pid);
  }
  /** Rotation players on the team this season. */
  rotation(team: string, season: number): ({ pid: string } & Track)[] {
    const out: ({ pid: string } & Track)[] = [];
    for (const id of this.rosters.get(team) ?? []) {
      const t = this.players.get(id)!;
      if (t.season === season && t.min >= 12 && t.games >= 3) out.push({ pid: id, ...t });
    }
    return out.sort((a, b) => b.val - a.val);
  }
}

export type NbaRaw = Omit<NbaGame, 'hMiss' | 'aMiss' | 'hb2b' | 'ab2b' | 'hrest' | 'arest'> & { stype: number };

export function readNbaGames(csv: string): NbaRaw[] {
  const rows = parseCsv(csv, ['game_id','season','season_type','game_date','team_abbreviation','team_home_away','team_score','field_goals_attempted','offensive_rebounds','total_turnovers','turnovers','free_throws_attempted'] as const);
  const by = new Map<string, typeof rows>();
  for (const r of rows) { const a = by.get(r.game_id); if (a) a.push(r); else by.set(r.game_id, [r]); }
  const out: NbaRaw[] = [];
  for (const [id, a] of by) {
    const h = a.find((r) => r.team_home_away === 'home'), w = a.find((r) => r.team_home_away === 'away');
    if (!h || !w) continue;
    const ps = (r: (typeof rows)[number]) => {
      const fga = num(r.field_goals_attempted), orb = num(r.offensive_rebounds), tov = num(r.total_turnovers) || num(r.turnovers), fta = num(r.free_throws_attempted);
      return fga == null || orb == null || tov == null || fta == null ? null : possessions({ fga, orb, tov, fta });
    };
    const p1 = ps(h), p2 = ps(w), hs = num(h.team_score), as = num(w.team_score);
    if (p1 == null || p2 == null || hs == null || as == null || hs === as) continue;
    const poss = (p1 + p2) / 2;
    if (poss < 60) continue;
    // Overtime is inferred from possessions only when the caller has no better source.
    out.push({ id, season: +h.season, stype: +h.season_type, day: dayNum(h.game_date), date: h.game_date, home: h.team_abbreviation, away: w.team_abbreviation, hs, as, poss, ot: 0, neutral: false });
  }
  return out.sort((x, y) => x.day - y.day || (x.id < y.id ? -1 : 1));
}

/** Player minutes in a game add up to 240, plus 25 for each overtime. */
export function setOvertimes(games: NbaRaw[], players: PlayerGame[]): void {
  const m = new Map<string, number>();
  for (const p of players) m.set(p.game, (m.get(p.game) ?? 0) + p.min);
  for (const g of games) g.ot = Math.max(0, Math.round(((m.get(g.id) ?? 480) / 2 - 240) / 25));
}

/** Add rest and missing-player value to finished games, in date order, using only what was known before each tip. */
export function enrich(games: NbaRaw[], players: PlayerGame[], book = new PlayerBook()): { games: NbaGame[]; book: PlayerBook; last: Map<string, number> } {
  const byGame = new Map<string, PlayerGame[]>();
  for (const p of players) { const a = byGame.get(p.game); if (a) a.push(p); else byGame.set(p.game, [p]); }
  const last = new Map<string, number>();
  const out: NbaGame[] = [];
  let i = 0;
  while (i < games.length) {
    let j = i;
    while (j < games.length && games[j].day === games[i].day) j++;
    for (let k = i; k < j; k++) {
      const g = games[k];
      const ps = byGame.get(g.id) ?? [];
      const played = new Set(ps.map((p) => p.pid));
      const miss = (t: string) => ps.length ? book.rotation(t, g.season).filter((r) => !played.has(r.pid)).reduce((s, r) => s + Math.max(0, r.val), 0) : 0;
      const rest = (t: string) => Math.min(4, g.day - (last.get(t) ?? g.day - 4));
      const hr = rest(g.home), ar = rest(g.away);
      out.push({ ...g, hMiss: miss(g.home), aMiss: miss(g.away), hrest: hr, arest: ar, hb2b: hr === 1, ab2b: ar === 1 });
    }
    for (let k = i; k < j; k++) {
      last.set(games[k].home, games[k].day);
      last.set(games[k].away, games[k].day);
      for (const p of byGame.get(games[k].id) ?? []) book.update(p);
    }
    i = j;
  }
  return { games: out, book, last };
}
