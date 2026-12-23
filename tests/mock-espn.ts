/** Local dry run: serves real ESPN values captured on 23 Dec 2026 (1:15 am ET) in ESPN's own response shape. */
import { readFileSync } from 'node:fs';

const [sb, rest] = readFileSync(new URL('./fixtures/espn-2026-12-23.txt', import.meta.url), 'utf8').split('\n#NFL\n');
const [nfl, r2] = rest.split('\n#IB\n');
const [ib, iff] = r2.trim().split('\n#IF\n');
const und = (s: string) => (s === '' || s === 'undefined' ? undefined : s);
const STATUS: Record<string, string> = { Ou: 'Out', Do: 'Doubtful', Qu: 'Questionable', Da: 'Day-To-Day', In: 'Injured Reserve' };
export function toEvent(l: string, seasonYear: number, week?: number) {
  const f = l.split('|');
  const team = (s: string, homeAway: string, score: string) => {
    const [id, abbreviation, displayName, shortDisplayName, color, alternateColor, summary] = s.split('~');
    return { homeAway, score, records: [{ type: 'total', summary }], team: { id, abbreviation, displayName, shortDisplayName, color, alternateColor } };
  };
  const o = f[15] ? f[15].split('~').map(und) : null;
  const status = { period: +f[3], displayClock: f[4], type: { name: f[2], state: f[2] === 'STATUS_FINAL' ? 'post' : f[2] === 'STATUS_IN_PROGRESS' ? 'in' : 'pre', shortDetail: f[5] } };
  return {
    id: f[0], date: f[1], season: { year: seasonYear, type: 2 }, week: week ? { number: week } : undefined, status,
    competitions: [{
      status, neutralSite: f[10] === '1', venue: { fullName: f[12], indoor: f[11] === '1', address: { city: f[13], state: f[14] } },
      competitors: [team(f[6], 'home', f[8]), team(f[7], 'away', f[9])],
      odds: o ? [{ provider: { name: 'DraftKings' }, moneyline: { home: { close: { odds: o[0] } }, away: { close: { odds: o[1] } } }, pointSpread: { home: { close: { line: o[2], odds: o[3] } }, away: { close: { odds: o[4] } } }, total: { over: { close: { line: o[5], odds: o[6] } }, under: { close: { line: o[5]?.replace('o', 'u'), odds: o[7] } } } }] : undefined,
    }],
  };
}
const etDay = (iso: string) => new Intl.DateTimeFormat('en-CA', { timeZone: 'America/New_York' }).format(new Date(iso)).replace(/-/g, '');
export const events = { nba: sb.trim().split('\n').map((l) => toEvent(l, 2027)), nfl: nfl.trim().split('\n').map((l) => toEvent(l, 2026, 16)) };
const inj = (s: string) => ({ injuries: [{ injuries: s.split('|').map((x) => { const [t, displayName, pos, st, type, back] = x.split('~'); return { status: STATUS[st], athlete: { displayName, position: { abbreviation: pos }, team: { abbreviation: t } }, details: { type, returnDate: und(back) ? `${/^12-2|^12-3/.test(back) ? 2026 : 2027}-${back}` : undefined } }; }) }] });
export const injuries = { nba: inj(ib), nfl: inj(iff) };

export function install() {
  const real = globalThis.fetch;
  globalThis.fetch = (async (u: string | URL | Request, init?: RequestInit) => {
    const url = String(u);
    const m = /site\.api\.espn\.com.*\/(nfl|nba)\/(\w+)(?:\?(.*))?$/.exec(url);
    if (m) {
      const lg = m[1] as 'nfl' | 'nba';
      if (m[2] === 'injuries') return Response.json(injuries[lg]);
      if (m[2] === 'scoreboard') { const day = new URLSearchParams(m[3]).get('dates'); return Response.json({ events: events[lg].filter((e) => !day || etDay(e.date) === day) }); }
      return new Response('not in fixture', { status: 404 });
    }
    if (/open-meteo/.test(url)) return new Response('not in fixture', { status: 404 });
    return real(u, init);
  }) as typeof fetch;
}
/** Rehearsal only: MOCK_NOW moves the clock, MOCK_SCORES="id:status:period:clock:home:away;..." changes a game. Never used by the real job. */
export function applyScores(spec: string) {
  for (const p of spec.split(';').filter(Boolean)) {
    const [id, st, period, clock, home, away] = p.split(',');
    for (const e of [...events.nba, ...events.nfl]) if (e.id === id) {
      const s = { period: +period, displayClock: clock, type: { name: st === 'post' ? 'STATUS_FINAL' : 'STATUS_IN_PROGRESS', state: st, shortDetail: st === 'post' ? 'Final' : `${clock} - Q${period}` } };
      e.status = s; e.competitions[0].status = s;
      e.competitions[0].competitors[0].score = home; e.competitions[0].competitors[1].score = away;
      e.competitions[0].odds = undefined;
    }
  }
}
if (process.env.MOCK_SCORES) applyScores(process.env.MOCK_SCORES);
if (process.env.MOCK_NOW) { const t = Date.parse(process.env.MOCK_NOW); Date.now = () => t; }
if (process.env.MOCK_ESPN) install();
