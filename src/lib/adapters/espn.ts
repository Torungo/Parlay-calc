/**
 * The only file that knows ESPN's undocumented JSON. Runs on the server job and in the browser (live scores).
 * Shapes were checked against real responses on 23 Dec 2026. Note: `dates` takes one day; ranges return HTTP 400.
 */
import type { BookOdds, Game, League, Team } from '../types';

const BASE = 'https://site.api.espn.com/apis/site/v2/sports';
const PATH: Record<League, string> = { nfl: 'football/nfl', nba: 'basketball/nba' };

/* eslint-disable @typescript-eslint/no-explicit-any */
type J = any;

export async function getJson(url: string, tries = 3, timeoutMs = 15000): Promise<J> {
  let err: unknown;
  for (let i = 0; i < tries; i++) {
    try {
      const r = await fetch(url, { signal: AbortSignal.timeout(timeoutMs) });
      if (r.ok) return await r.json();
      err = new Error(`HTTP ${r.status}`);
      if (r.status === 404 || r.status === 400) break;
    } catch (e) { err = e; }
    if (i < tries - 1) await new Promise((r) => setTimeout(r, 800 * (i + 1)));
  }
  throw new Error(`${new URL(url).host}: ${(err as Error)?.message ?? 'failed'}`);
}

/** ESPN game days run on US Eastern time. */
export function espnDay(offset = 0, now = Date.now()): string {
  return new Intl.DateTimeFormat('en-CA', { timeZone: 'America/New_York' }).format(new Date(now + offset * 864e5)).replace(/-/g, '');
}

export async function fetchDay(league: League, day: string): Promise<{ games: Game[]; odds: Map<string, BookOdds> }> {
  return parseScoreboard(await getJson(`${BASE}/${PATH[league]}/scoreboard?dates=${day}&limit=100`), league);
}
export const fetchSummary = (league: League, id: string): Promise<J> => getJson(`${BASE}/${PATH[league]}/summary?event=${id}`);
export const fetchInjuries = (league: League): Promise<J> => getJson(`${BASE}/${PATH[league]}/injuries`);

const REAL: Record<League, Set<string>> = {
  nfl: new Set('ARI ATL BAL BUF CAR CHI CIN CLE DAL DEN DET GB HOU IND JAX KC LAR LAC LV MIA MIN NE NO NYG NYJ PHI PIT SEA SF TB TEN WSH'.split(' ')),
  nba: new Set('ATL BOS BKN CHA CHI CLE DAL DEN DET GS HOU IND LAC LAL MEM MIA MIL MIN NO NY OKC ORL PHI PHX POR SA SAC TOR UTAH WSH'.split(' ')),
};

export function parseScoreboard(d: J, league: League): { games: Game[]; odds: Map<string, BookOdds> } {
  if (!Array.isArray(d?.events)) throw new Error('ESPN scoreboard: no events array');
  const games: Game[] = [];
  const odds = new Map<string, BookOdds>();
  for (const e of d.events) {
    const c = e?.competitions?.[0];
    const h = c?.competitors?.find((x: J) => x.homeAway === 'home'), a = c?.competitors?.find((x: J) => x.homeAway === 'away');
    if (!h?.team || !a?.team || !e.id || !e.date) continue;
    const home = team(h), away = team(a);
    const st = c.status ?? e.status, type = st?.type ?? {};
    const status: Game['status'] = /POSTPONED|CANCELED|SUSPENDED|FORFEIT/.test(type.name ?? '') ? 'postponed'
      : type.state === 'in' ? 'live' : type.state === 'post' ? 'final' : 'pre';
    const g: Game = {
      id: String(e.id), league, start: new Date(e.date).toISOString(), status,
      detail: type.shortDetail ?? type.detail ?? '', period: st?.period ?? 0, clock: st?.displayClock ?? '', clockSecs: clockSecs(st),
      home, away,
      homeScore: status === 'pre' || status === 'postponed' ? null : toInt(h.score), awayScore: status === 'pre' || status === 'postponed' ? null : toInt(a.score),
      neutral: !!c.neutralSite, playoffs: e.season?.type === 3, preseason: e.season?.type === 1,
      exhibition: !REAL[league].has(home.abbr) || !REAL[league].has(away.abbr),
      venue: c.venue?.fullName ?? '', city: [c.venue?.address?.city, c.venue?.address?.state].filter(Boolean).join(', '), indoor: !!c.venue?.indoor,
      season: e.season?.year ?? 0, week: e.week?.number ?? null,
    };
    const s = c.situation;
    if (league === 'nfl' && status === 'live' && s) {
      const pid = String(s.possession ?? '');
      g.possession = pid === home.id ? 'home' : pid === away.id ? 'away' : null;
      g.down = s.down > 0 ? s.down : null;
      g.situation = s.downDistanceText ?? null;
      const m = /^([A-Z]+)\s+(\d+)$/.exec(s.possessionText ?? '');
      if (g.possession && /^50$/.test(s.possessionText ?? '')) g.yardsToEndzone = 50;
      else if (g.possession && m) g.yardsToEndzone = m[1] === g[g.possession].abbr ? 100 - +m[2] : +m[2];
    }
    games.push(g);
    const o = parseOdds(c.odds, new Date().toISOString());
    if (o && status === 'pre') odds.set(g.id, o);
  }
  return { games, odds };
}

function team(x: J): Team {
  const t = x.team;
  return {
    id: String(t.id), abbr: t.abbreviation, name: t.displayName, short: t.shortDisplayName ?? t.name,
    color: `#${t.color ?? '3b4a6b'}`, alt: `#${t.alternateColor ?? 'cfd8ea'}`,
    record: x.records?.find((r: J) => r.type === 'total')?.summary,
  };
}
const toInt = (v: unknown): number | null => { const n = parseInt(String(v), 10); return Number.isFinite(n) ? n : null; };
function clockSecs(st: J): number {
  const m = /^(\d+):(\d+)/.exec(st?.displayClock ?? '');
  if (m) return +m[1] * 60 + +m[2];
  const s = parseFloat(st?.displayClock ?? '');
  return Number.isFinite(s) ? s : Number(st?.clock) || 0;
}

/** "-110" -> -110, "EVEN" -> 100, "o218.5" -> 218.5. Anything else is null, never a guess. */
export function american(v: unknown): number | null {
  if (typeof v === 'string' && /^even$/i.test(v.trim())) return 100;
  const n = Number(v);
  return v != null && v !== '' && Number.isFinite(n) && Math.abs(n) >= 100 ? n : null;
}
const line = (v: unknown): number | null => {
  if (typeof v === 'string' && /^pk$/i.test(v.trim())) return 0;
  const n = parseFloat(String(v ?? '').replace(/^[ou]/i, ''));
  return Number.isFinite(n) ? n : null;
};

/** DraftKings prices embedded in ESPN's scoreboard. `close` holds the current price before the game starts. */
function parseOdds(list: J, asOf: string): BookOdds | null {
  const o = Array.isArray(list) ? list.find((x: J) => x && /draft\s*kings/i.test(x.provider?.name ?? '')) : null;
  if (!o) return null;
  const cur = (x: J) => x?.close ?? x?.current ?? null;
  const mh = american(cur(o.moneyline?.home)?.odds), ma = american(cur(o.moneyline?.away)?.odds);
  const sh = cur(o.pointSpread?.home), sa = cur(o.pointSpread?.away), to = cur(o.total?.over), tu = cur(o.total?.under);
  const sl = line(sh?.line), s1 = american(sh?.odds), s2 = american(sa?.odds), tl = line(to?.line), t1 = american(to?.odds), t2 = american(tu?.odds);
  const out: BookOdds = {
    book: 'draftkings', asOf, source: 'ESPN',
    ml: mh != null && ma != null ? { home: mh, away: ma } : null,
    spread: sl != null && s1 != null && s2 != null ? { line: sl, home: s1, away: s2 } : null,
    total: tl != null && t1 != null && t2 != null ? { line: tl, over: t1, under: t2 } : null,
  };
  return out.ml || out.spread || out.total ? out : null;
}

export type EspnInjury = { team: string; name: string; pos: string; status: string; note: string; back: string | null };
export function parseInjuries(d: J): EspnInjury[] {
  if (!Array.isArray(d?.injuries)) throw new Error('ESPN injuries: unexpected shape');
  const out: EspnInjury[] = [];
  for (const t of d.injuries) for (const i of t.injuries ?? []) {
    const a = i.athlete;
    if (!a?.displayName || !i.status) continue;
    out.push({
      team: a.team?.abbreviation ?? '', name: a.displayName, pos: a.position?.abbreviation ?? '', status: i.status,
      note: [i.details?.type, i.details?.detail].filter((x: unknown) => x && x !== 'Not Specified').join(', '), back: i.details?.returnDate ?? null,
    });
  }
  return out;
}

export const nameKey = (s: string): string =>
  s.normalize('NFD').replace(/[\u0300-\u036f]/g, '').toLowerCase().replace(/\b(jr|sr|ii|iii|iv|v)\b\.?/g, '').replace(/[^a-z]/g, '');

export type EspnBox = {
  teams: { abbr: string; home: boolean; fga: number; orb: number; tov: number; fta: number }[];
  players: { id: string; name: string; team: string; min: number; pts: number; fgm: number; fga: number; ftm: number; fta: number; orb: number; drb: number; ast: number; stl: number; blk: number; tov: number; pf: number }[];
};
/** NBA box score from the summary endpoint. Returns null when a needed stat is missing. */
export function parseNbaBox(d: J): EspnBox | null {
  const T = d?.boxscore?.teams, P = d?.boxscore?.players;
  if (!Array.isArray(T) || T.length !== 2 || !Array.isArray(P)) return null;
  const pair = (s: string | undefined, i: number) => Number((s ?? '').split('-')[i]);
  const teams = T.map((t: J) => {
    const m = new Map<string, string>(t.statistics.map((s: J) => [s.name, s.displayValue]));
    return {
      abbr: t.team.abbreviation as string, home: t.homeAway === 'home', fga: pair(m.get('fieldGoalsMade-fieldGoalsAttempted'), 1), fta: pair(m.get('freeThrowsMade-freeThrowsAttempted'), 1),
      orb: Number(m.get('offensiveRebounds')), tov: Number(m.get('totalTurnovers') ?? m.get('turnovers')),
    };
  });
  if (teams.some((t) => [t.fga, t.fta, t.orb, t.tov].some((v) => !Number.isFinite(v)))) return null;
  const players: EspnBox['players'] = [];
  for (const t of P) {
    const s = t.statistics?.[0];
    if (!s?.keys) continue;
    const at = (row: string[], k: string) => row[s.keys.indexOf(k)];
    for (const x of s.athletes ?? []) {
      if (x.didNotPlay || !x.stats?.length) continue;
      const v = (k: string) => Number(at(x.stats, k)) || 0;
      const fg = at(x.stats, 'fieldGoalsMade-fieldGoalsAttempted'), ft = at(x.stats, 'freeThrowsMade-freeThrowsAttempted');
      players.push({
        id: String(x.athlete.id), name: x.athlete.displayName, team: t.team.abbreviation, min: v('minutes'), pts: v('points'), fgm: pair(fg, 0) || 0, fga: pair(fg, 1) || 0, ftm: pair(ft, 0) || 0, fta: pair(ft, 1) || 0,
        orb: v('offensiveRebounds'), drb: v('defensiveRebounds'), ast: v('assists'), stl: v('steals'), blk: v('blocks'), tov: v('turnovers'), pf: v('fouls'),
      });
    }
  }
  return { teams, players };
}
