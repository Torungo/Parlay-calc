/**
 * The Odds API v4. Server only: the key comes from the ODDS_API_KEY secret and never reaches the browser.
 * Written from the published v4 reference; it has not yet been run against a live response because no key exists yet.
 */
import type { BookId, BookOdds, League } from '../types';
import { nameKey } from './espn';

const SPORT: Record<League, string> = { nfl: 'americanfootball_nfl', nba: 'basketball_nba' };
export type OddsPull = { games: { home: string; away: string; start: string; books: BookOdds[] }[]; remaining: number | null; at: string };

export async function pullOdds(league: League, key: string): Promise<OddsPull> {
  const u = new URL(`https://api.the-odds-api.com/v4/sports/${SPORT[league]}/odds`);
  u.search = new URLSearchParams({ apiKey: key, regions: 'us', markets: 'h2h,spreads,totals', oddsFormat: 'american', dateFormat: 'iso' }).toString();
  const r = await fetch(u, { signal: AbortSignal.timeout(20000) });
  const left = Number(r.headers.get('x-requests-remaining') ?? NaN);
  // Never include the URL in an error: it holds the key.
  if (!r.ok) throw new Error(`The Odds API returned HTTP ${r.status}`);
  return { games: parseOddsApi(await r.json(), new Date().toISOString()), remaining: Number.isFinite(left) ? left : null, at: new Date().toISOString() };
}

type Outcome = { name: string; price: number; point?: number };
type Ev = { commence_time: string; home_team: string; away_team: string; bookmakers?: { key: string; last_update?: string; markets?: { key: string; last_update?: string; outcomes: Outcome[] }[] }[] };

export function parseOddsApi(d: unknown, at: string): OddsPull['games'] {
  if (!Array.isArray(d)) throw new Error('The Odds API: expected a list of games');
  return (d as Ev[]).map((e) => {
    const books: BookOdds[] = [];
    for (const b of e.bookmakers ?? []) {
      if (b.key !== 'draftkings' && b.key !== 'fanduel') continue;
      const m = (k: string) => b.markets?.find((x) => x.key === k);
      const pick = (k: string, n: string) => m(k)?.outcomes.find((o) => o.name === n);
      const h = pick('h2h', e.home_team), a = pick('h2h', e.away_team), sh = pick('spreads', e.home_team), sa = pick('spreads', e.away_team), o = pick('totals', 'Over'), u = pick('totals', 'Under');
      books.push({
        book: b.key as BookId, asOf: m('h2h')?.last_update ?? b.last_update ?? at, source: 'The Odds API',
        ml: h && a ? { home: h.price, away: a.price } : null,
        spread: sh?.point != null && sa ? { line: sh.point, home: sh.price, away: sa.price } : null,
        total: o?.point != null && u ? { line: o.point, over: o.price, under: u.price } : null,
      });
    }
    return { home: e.home_team, away: e.away_team, start: e.commence_time, books };
  });
}

const clean = (s: string) => nameKey(s.replace(/^LA /, 'Los Angeles '));
/** Same teams and start times within 18 hours. */
export const matches = (o: { home: string; away: string; start: string }, g: { home: string; away: string; start: string }): boolean =>
  clean(o.home) === clean(g.home) && clean(o.away) === clean(g.away) && Math.abs(Date.parse(o.start) - Date.parse(g.start)) < 18 * 36e5;
