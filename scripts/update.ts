/**
 * The scheduled job. Fetches games, odds, injuries, weather and history; runs 100,000 simulations per game;
 * saves predictions before kickoff, freezes them at kickoff and grades finished games.
 *
 *   tsx scripts/update.ts <stateDir> <publicDataDir>
 *
 * stateDir   small files kept on the `state` branch (ledger, cached odds, model inputs)
 * publicDir  what the website reads
 */
import { existsSync, mkdirSync, readFileSync, writeFileSync } from 'node:fs';
import { espnDay, fetchDay, fetchInjuries, fetchSummary, nameKey, parseInjuries, parseNbaBox, type EspnInjury } from '../src/lib/adapters/espn';
import { matches, pullOdds, type OddsPull } from '../src/lib/adapters/oddsapi';
import { kickoffWeather, RETRACTABLE, type Weather } from '../src/lib/adapters/weather';
import { summarize, toJoint, type Joint } from '../src/lib/engine/joint';
import { gradeEntry, recordPrediction } from '../src/lib/grade';
import { nflBase, priceGame, runSim } from '../src/lib/pipeline';
import { buildNba, dayNum, possessions, predictNba, type NbaGame } from '../src/lib/ratings/nba';
import { enrich, gameScore, readNbaGames, readPlayers, setOvertimes, type NbaRaw, type PlayerBook, type PlayerGame } from '../src/lib/ratings/nba-data';
import { buildNfl, injuryPoints, nflTeam, predictNfl, QbBook, weekIndex, NFL_CFG, type Factor, type NflGame } from '../src/lib/ratings/nfl';
import { addTeamEpa, readNflGames, readQbGames, type QbRow } from '../src/lib/ratings/nfl-data';
import { hashSeed } from '../src/lib/rng';
import type { BookId, BookOdds, Feed, Game, GameCard, GameSim, Index, Injury, League, LedgerEntry, LiveBase, Weights } from '../src/lib/types';
import WEIGHTS from '../src/data/weights.json';

const [STATE = 'state', OUT = 'public/data'] = process.argv.slice(2);
mkdirSync(STATE, { recursive: true });
mkdirSync(`${OUT}/games`, { recursive: true });
const now = Date.now(), nowIso = new Date(now).toISOString();
const load = <T>(f: string, d: T): T => (existsSync(`${STATE}/${f}`) ? (JSON.parse(readFileSync(`${STATE}/${f}`, 'utf8')) as T) : d);
const feeds: Feed[] = [];
const prevIndex = load<Index | null>('index.json', null);
const lastOk = (name: string) => prevIndex?.feeds.find((f) => f.name === name)?.at ?? null;
async function feed<T>(name: string, fn: () => Promise<T>): Promise<T | null> {
  try {
    const v = await fn();
    feeds.push({ name, ok: true, at: nowIso });
    return v;
  } catch (e) {
    const note = String((e as Error).message ?? e).slice(0, 160);
    console.error(`FEED FAILED ${name}: ${note}`);
    feeds.push({ name, ok: false, at: lastOk(name), note });
    return null;
  }
}
async function text(url: string): Promise<string> {
  for (let i = 0; ; i++) {
    try {
      const r = await fetch(url, { signal: AbortSignal.timeout(60000) });
      if (!r.ok) throw new Error(`HTTP ${r.status} for ${url.split('/').pop()}`);
      return await r.text();
    } catch (e) { if (i >= 2) throw e; await new Promise((r) => setTimeout(r, 2000)); }
  }
}

/** Everything needed to rebuild a game's simulations exactly (same inputs + same seed = same 100,000 scores). */
type SavedSim = Omit<GameSim, 'summary' | 'joint' | 'live'> & { base: LiveBase };
const sims = load<Record<string, SavedSim>>('sims.json', {});
const ledger = load<LedgerEntry[]>('ledger.json', []);
const byId = new Map(ledger.map((e) => [e.id, e]));

// ---------- 1. Games ----------
const HORIZON: Record<League, [number, number]> = { nfl: [-2, 8], nba: [-2, 4] };
type Slate = { games: Game[]; odds: Map<string, BookOdds> };
async function slate(league: League): Promise<Slate> {
  const games = new Map<string, Game>(), odds = new Map<string, BookOdds>();
  const [a, b] = HORIZON[league];
  for (let d = a; d <= b; d++) {
    const r = await fetchDay(league, espnDay(d, now));
    for (const g of r.games) if (!g.preseason && !g.exhibition) games.set(g.id, g);
    r.odds.forEach((o, id) => odds.set(id, o));
  }
  return { games: [...games.values()], odds };
}
const slates: Record<League, Slate | null> = {
  nfl: await feed('NFL schedule and scores (ESPN)', () => slate('nfl')),
  nba: await feed('NBA schedule and scores (ESPN)', () => slate('nba')),
};

// ---------- 2. Odds ----------
type OddsState = { pulls: Partial<Record<League, OddsPull>>; remaining: number | null; asOf: string | null };
const oddsState = load<OddsState>('odds.json', { pulls: {}, remaining: null, asOf: null });
const KEY = process.env.ODDS_API_KEY;
const force = process.env.FORCE_ODDS === 'true';
if (KEY) {
  // A new calendar month resets the free allowance, so an old "0 left" does not block forever.
  if (oddsState.asOf && oddsState.asOf.slice(0, 7) !== nowIso.slice(0, 7)) oddsState.remaining = null;
  for (const league of ['nfl', 'nba'] as const) {
    if (!slates[league]?.games.some((g) => g.status === 'pre')) continue;
    const last = oddsState.pulls[league]?.at;
    const due = !last || now - Date.parse(last) > 11.5 * 36e5;
    if (!(due || force) || (oddsState.remaining != null && oddsState.remaining < 3)) continue;
    const r = await feed(`${league.toUpperCase()} odds (The Odds API)`, () => pullOdds(league, KEY));
    if (r) { oddsState.pulls[league] = r; oddsState.remaining = r.remaining; oddsState.asOf = r.at; }
  }
}
function oddsFor(g: Game): Partial<Record<BookId, BookOdds>> {
  const out: Partial<Record<BookId, BookOdds>> = {};
  const pull = oddsState.pulls[g.league]?.games.find((o) => matches(o, { home: g.home.name, away: g.away.name, start: g.start }));
  for (const b of pull?.books ?? []) out[b.book] = b;
  // ESPN carries DraftKings prices and is read every run, so use whichever DraftKings price is newer.
  const e = slates[g.league]?.odds.get(g.id);
  if (e && (!out.draftkings || Date.parse(e.asOf) > Date.parse(out.draftkings.asOf))) out.draftkings = e;
  return out;
}

// ---------- 3. Ratings ----------
type Inputs = { base: LiveBase; modelHome: number; modelAway: number; factors: Factor[]; notes: string[]; injuries: GameSim['injuries'] };
const r1 = (x: number) => Math.round(x * 10) / 10;
const strip = (l: Injury[]) => l.sort((a, b) => b.counted - a.counted).slice(0, 14);

async function nflModel(games: Game[]): Promise<Map<string, Inputs>> {
  const out = new Map<string, Inputs>();
  const season = Math.max(...games.map((g) => g.season));
  const V = 'https://github.com/nflverse/nflverse-data/releases/download';
  const hist = await feed('NFL history (nflverse)', async () => {
    const all = readNflGames(await text('https://raw.githubusercontent.com/nflverse/nfldata/master/data/games.csv'), season - 3);
    const qb: QbRow[] = [];
    for (let y = season - 3; y <= season; y++) {
      try {
        addTeamEpa(all, await text(`${V}/stats_team/stats_team_week_${y}.csv`));
        qb.push(...readQbGames(await text(`${V}/stats_player/stats_player_week_${y}.csv`)));
      } catch (e) { if (y !== season) throw e; }
    }
    return { all, qb };
  });
  if (!hist) return out;
  const inj = await feed('NFL injuries (ESPN)', async () => parseInjuries(await fetchInjuries('nfl')));
  const book = new QbBook(hist.qb);
  const isOut = (i: EspnInjury) => /^(out|doubtful|injured reserve|suspension)$/i.test(i.status);
  const seasonStart = weekIndex(season, 0, NFL_CFG.offseason);
  // Real finals that nflverse has not published yet still count toward ratings (score only, no play-by-play).
  for (const g of games) {
    const h = hist.all.find((x) => x.espn === g.id);
    if (h && g.status === 'final' && h.hs == null && g.homeScore != null) { h.hs = g.homeScore; h.as = g.awayScore; }
  }
  let wxOk = 0, wxAsked = 0;
  for (const g of games) {
    if (g.status !== 'pre' || now >= Date.parse(g.start)) continue;
    const h = hist.all.find((x) => x.espn === g.id);
    const notes: string[] = [];
    const teamInj = (abbr: string) => (inj ?? []).filter((i) => i.team === abbr);
    const starter = (side: 'home' | 'away') => {
      const t = nflTeam(g[side].abbr);
      const listed = side === 'home' ? { id: h?.hqb, name: h?.hqbName } : { id: h?.aqb, name: h?.aqbName };
      const outs = new Map(teamInj(g[side].abbr).filter((i) => isOut(i) && i.pos === 'QB').map((i) => [nameKey(i.name), i.status.toLowerCase()]));
      const use = new Map<string, { name: string; db: number; last: number }>();
      for (const q of hist.qb) if (q.team === t && q.t > seasonStart) { const u = use.get(q.id) ?? { name: q.name, db: 0, last: 0 }; u.db += q.db; u.last = Math.max(u.last, q.t); use.set(q.id, u); }
      const recent = [...use.entries()].sort((a, b) => b[1].last - a[1].last || b[1].db - a[1].db);
      const cand = [...(listed.id ? [[listed.id, { name: listed.name ?? '', db: 0, last: 0 }] as const] : []), ...recent];
      const ok = cand.find(([, u]) => !outs.has(nameKey(u.name)));
      if (listed.name && outs.has(nameKey(listed.name))) notes.push(`${g[side].short}: ${listed.name} is listed as ${outs.get(nameKey(listed.name))}, so the model uses ${ok ? ok[1].name : 'a typical backup'}.`);
      return ok ? { id: ok[0], name: ok[1].name } : { id: '', name: 'a typical backup' };
    };
    const hq = starter('home'), aq = starter('away');
    const mapInj = (abbr: string): Injury[] => teamInj(abbr).filter((i) => i.status !== 'Active').map((i) => {
      const w = isOut(i) && i.pos !== 'QB' && i.status !== 'Injured Reserve' ? injuryPoints([i.pos]) : { off: 0, def: 0 };
      return { name: i.name, pos: i.pos, status: i.status, note: i.note, counted: r1(w.off + w.def) };
    });
    const hi = mapInj(g.home.abbr), ai = mapInj(g.away.abbr);
    const pts = (l: Injury[]) => injuryPoints(l.filter((i) => i.counted > 0).map((i) => i.pos));
    const indoor = g.indoor || RETRACTABLE.has(g.home.abbr) || h?.roof === 'dome' || h?.roof === 'closed';
    let wx: Weather | null = null;
    if (!indoor && !g.neutral) {
      wxAsked++;
      try { wx = await kickoffWeather(g.home.abbr, g.start); if (wx) wxOk++; } catch (e) { console.error('weather', g.home.abbr, (e as Error).message); }
      notes.push(wx ? `Kickoff forecast: ${Math.round(wx.temp)}\u00b0F, wind ${Math.round(wx.wind)} mph${wx.heavy ? ', heavy rain or snow' : wx.snow > 0 ? ', some snow' : wx.rain > 0 ? ', some rain' : ''}.` : 'No kickoff forecast yet, so weather is not included.');
    }
    const week = h?.week ?? (g.playoffs ? 18 + (g.week ?? 1) : g.week ?? 1);
    const m = buildNfl(hist.all, book, g.season, week);
    const p = predictNfl(m, {
      home: nflTeam(g.home.abbr), away: nflTeam(g.away.abbr), hqb: hq.id, aqb: aq.id, hrest: h?.hrest ?? 7, arest: h?.arest ?? 7, neutral: g.neutral,
      roof: indoor ? 'dome' : 'outdoors', temp: wx?.temp ?? null, wind: wx?.wind ?? null, heavyPrecip: wx?.heavy, hInj: pts(hi), aInj: pts(ai),
    });
    notes.unshift(`Quarterbacks used: ${aq.name} (${g.away.abbr}) and ${hq.name} (${g.home.abbr}).`);
    const mh = r1(p.home), ma = r1(p.away);
    out.set(g.id, { base: nflBase(mh, ma, g.playoffs), modelHome: mh, modelAway: ma, factors: p.factors.map((f) => ({ ...f, pts: r1(f.pts) })), notes, injuries: { home: strip(hi), away: strip(ai), asOf: inj ? nowIso : null } });
  }
  if (wxAsked) feeds.push({ name: 'Weather (Open-Meteo)', ok: wxOk > 0, at: wxOk ? nowIso : lastOk('Weather (Open-Meteo)'), note: `${wxOk} of ${wxAsked} outdoor games` });
  return out;
}

async function nbaModel(games: Game[]): Promise<Map<string, Inputs>> {
  const out = new Map<string, Inputs>();
  const season = Math.max(...games.map((g) => g.season));
  const V = 'https://github.com/sportsdataverse/sportsdataverse-data/releases/download';
  const hist = await feed('NBA box scores (ESPN)', async () => {
    const raw: NbaRaw[] = [], pl: PlayerGame[] = [];
    for (const y of [season - 1, season]) {
      raw.push(...readNbaGames(await text(`${V}/espn_nba_team_boxscores/team_box_${y}.csv`)));
      pl.push(...readPlayers(await text(`${V}/espn_nba_player_boxscores/player_box_${y}.csv`)));
    }
    const have = new Set(raw.map((g) => g.id));
    // The bulk file is refreshed about once a day; fill the gap straight from ESPN.
    for (const g of games.filter((x) => x.status === 'final' && !have.has(x.id))) {
      let b: ReturnType<typeof parseNbaBox> = null;
      try { b = parseNbaBox(await fetchSummary('nba', g.id)); } catch (e) { console.error('box score', g.id, (e as Error).message); }
      const h = b?.teams.find((t) => t.home), a = b?.teams.find((t) => !t.home);
      if (!b || !h || !a || g.homeScore == null || g.awayScore == null) continue;
      const date = new Intl.DateTimeFormat('en-CA', { timeZone: 'America/New_York' }).format(new Date(g.start));
      raw.push({ id: g.id, season: g.season, stype: 2, day: dayNum(date), date, home: g.home.abbr, away: g.away.abbr, hs: g.homeScore, as: g.awayScore, poss: (possessions(h) + possessions(a)) / 2, ot: 0, neutral: g.neutral });
      for (const p of b.players) if (p.min > 0) pl.push({ game: g.id, day: dayNum(date), season: g.season, pid: p.id, name: p.name, team: p.team, min: p.min, gs: gameScore(p) });
    }
    const REAL = new Set(games.flatMap((g) => [g.home.abbr, g.away.abbr]));
    const n = new Map<string, number>();
    for (const g of raw) { n.set(g.home, (n.get(g.home) ?? 0) + 1); n.set(g.away, (n.get(g.away) ?? 0) + 1); }
    const real = raw.filter((g) => [g.home, g.away].every((t) => REAL.has(t) || (n.get(t) ?? 0) > 60)).sort((x, y) => x.day - y.day);
    setOvertimes(real, pl);
    return enrich(real, pl);
  });
  if (!hist) return out;
  const inj = await feed('NBA injuries (ESPN)', async () => parseInjuries(await fetchInjuries('nba')));
  const book: PlayerBook = hist.book;
  const teamDays = new Map<string, number[]>();
  const dayOf = (iso: string) => dayNum(new Intl.DateTimeFormat('en-CA', { timeZone: 'America/New_York' }).format(new Date(iso)));
  for (const g of hist.games) for (const t of [g.home, g.away]) (teamDays.get(t) ?? teamDays.set(t, []).get(t)!).push(g.day);
  for (const g of games) for (const t of [g.home.abbr, g.away.abbr]) if (g.status !== 'postponed') (teamDays.get(t) ?? teamDays.set(t, []).get(t)!).push(dayOf(g.start));
  const today = dayNum(espnDay(0, now).replace(/(\d{4})(\d\d)(\d\d)/, '$1-$2-$3'));
  const model = buildNba(hist.games as NbaGame[], season, today + 1);
  for (const g of games) {
    if (g.status !== 'pre' || now >= Date.parse(g.start)) continue;
    const d = dayOf(g.start), date = new Date((d + 10957) * 864e5).toISOString().slice(0, 10);
    const rest = (t: string) => Math.min(4, d - Math.max(d - 4, ...(teamDays.get(t) ?? []).filter((x) => x < d)));
    const side = (abbr: string): { list: Injury[]; miss: number } => {
      const rot = book.rotation(abbr, season);
      let miss = 0;
      const seen = new Set<string>();
      const list = (inj ?? []).filter((i) => i.team === abbr).map((i) => {
        const p = rot.find((r) => nameKey(r.name) === nameKey(i.name));
        // Chance of sitting: Out = 1 (0.5 if ESPN expects a return by game day), day-to-day = 0.4. These two are assumptions, not fitted.
        const sit = /^out/i.test(i.status) ? (i.back && i.back <= date ? 0.5 : 1) : 0.4;
        const v = p ? Math.max(0, p.val) * sit : 0;
        if (p) seen.add(p.pid);
        miss += v;
        return { name: i.name, pos: i.pos, status: i.status, note: i.note, counted: r1(v * (model.cfg.missPt + model.cfg.missDef)) };
      });
      // Rotation players who have not appeared for over two weeks and are not on the injury list: treat as unavailable.
      for (const p of rot) if (!seen.has(p.pid) && d - p.last > 16) miss += Math.max(0, p.val);
      return { list, miss };
    };
    const H = side(g.home.abbr), A = side(g.away.abbr);
    const hr = rest(g.home.abbr), ar = rest(g.away.abbr);
    let p;
    try { p = predictNba(model, { home: g.home.abbr, away: g.away.abbr, neutral: g.neutral, hb2b: hr === 1, ab2b: ar === 1, hrest: hr, arest: ar, hMiss: H.miss, aMiss: A.miss }); } catch (e) { console.error((e as Error).message); continue; }
    const notes: string[] = [`Expected pace: ${Math.round(p.pace)} possessions each.`];
    if (hr === 1) notes.push(`${g.home.short} played the night before.`);
    if (ar === 1) notes.push(`${g.away.short} played the night before.`);
    if (!inj) notes.push('Injury feed was unavailable, so injuries are not included.');
    const pace = r1(p.pace), mh = r1(p.home), ma = r1(p.away);
    out.set(g.id, { base: { league: 'nba', pace, pppHome: mh / pace, pppAway: ma / pace, playoffs: g.playoffs }, modelHome: mh, modelAway: ma, factors: p.factors.map((f) => ({ ...f, pts: r1(f.pts) })), notes, injuries: { home: strip(H.list), away: strip(A.list), asOf: inj ? nowIso : null } });
  }
  return out;
}

const guard = async (l: League, fn: (g: Game[]) => Promise<Map<string, Inputs>>): Promise<Map<string, Inputs>> => {
  const gs = slates[l]?.games ?? [];
  if (!gs.some((g) => g.status === 'pre')) return new Map();
  try { return await fn(gs); } catch (e) { console.error(l, 'ratings failed', e); feeds.push({ name: `${l.toUpperCase()} ratings`, ok: false, at: null, note: String((e as Error).message).slice(0, 160) }); return new Map(); }
};
const inputs = new Map([...(await guard('nfl', nflModel)), ...(await guard('nba', nbaModel))]);

// ---------- 4. Simulate, price, save ----------
const weights = WEIGHTS as Record<League, Weights>;
const cards: GameCard[] = [];
const spark = (j: Joint) => {
  const s = summarize(j).margin, step = 3, lo = -46.5;
  const counts = new Array(31).fill(0);
  s.counts.forEach((c, i) => { const k = Math.floor((s.lo + i - lo) / step); counts[Math.max(0, Math.min(30, k))] += c; });
  return { lo, step, counts };
};
/** For live games the starting strengths lean on the closing line as heavily as the backtest says they should. */
function liveBase(s: SavedSim, o: BookOdds | null | undefined, w: Weights): LiveBase {
  if (!o?.spread || !o.total) return s.base;
  const mh = (o.total.line - o.spread.line) / 2, ma = (o.total.line + o.spread.line) / 2;
  const h = w.spread * mh + (1 - w.spread) * s.modelHome, a = w.spread * ma + (1 - w.spread) * s.modelAway;
  return s.base.league === 'nfl' ? nflBase(r1(h), r1(a), s.base.playoffs) : { ...s.base, pppHome: h / s.base.pace, pppAway: a / s.base.pace };
}
let simulated = 0;
for (const league of ['nfl', 'nba'] as const) {
  const sl = slates[league];
  if (!sl) {
    // Feed down: keep showing the last saved games. The page shows the feed's last good time.
    cards.push(...(prevIndex?.games.filter((g) => g.league === league) ?? []));
    for (const g of prevIndex?.games.filter((x) => x.league === league) ?? []) writeSim(g.id);
    continue;
  }
  for (const g of sl.games) {
    const inp = inputs.get(g.id);
    if (inp) {
      const inputsHash = hashSeed(JSON.stringify(inp.base)).toString(16);
      const old = sims[g.id];
      sims[g.id] = { id: g.id, seed: hashSeed(`100k:${g.id}`), simulatedAt: old?.inputsHash === inputsHash ? old.simulatedAt : nowIso, inputsHash, modelHome: inp.modelHome, modelAway: inp.modelAway, factors: inp.factors, notes: inp.notes, injuries: inp.injuries, base: inp.base };
    }
    const prevCard = prevIndex?.games.find((x) => x.id === g.id);
    const frozen = byId.get(g.id);
    // Before the start: latest odds. After it: the odds saved with the frozen prediction.
    const fresh = oddsFor(g);
    const pre = g.status === 'pre' && now < Date.parse(g.start);
    const odds = pre ? { ...fresh } : prevCard?.odds ?? (frozen?.odds ? { [frozen.odds.book]: frozen.odds } : {});
    const card: GameCard = { ...g, odds, priced: {}, sim: null, why: null };
    const s = sims[g.id];
    if (s) {
      const run = writeSim(g.id)!;
      const w = weights[league];
      for (const b of ['draftkings', 'fanduel'] as const) if (odds[b]) card.priced[b] = priceGame(run.joint, odds[b], w);
      const main = odds.draftkings ?? odds.fanduel ?? null;
      const pr = priceGame(run.joint, main ?? undefined, w);
      card.sim = { simulatedAt: s.simulatedAt, homeWin: run.summary.homeWin, awayWin: run.summary.awayWin, tie: run.summary.tie, projHome: run.summary.meanHome, projAway: run.summary.meanAway, seed: s.seed, live: liveBase(s, main, w), spark: spark(run.joint) };
      card.why = why(g, s);
      if (pre) {
        const mini = (t: Game['home']) => ({ abbr: t.abbr, color: t.color, alt: t.alt });
        const e = recordPrediction(frozen, {
          id: g.id, league, season: g.season, start: g.start, home: mini(g.home), away: mini(g.away), madeAt: nowIso, frozen: false,
          projHome: r1(run.summary.meanHome), projAway: r1(run.summary.meanAway), odds: main, ml: pr.ml, spread: pr.spread, total: pr.total, result: null,
        }, now);
        if (e) byId.set(g.id, e);
      }
    }
    if (!pre) {
      const e = recordPrediction(byId.get(g.id), null, now);
      if (e) byId.set(g.id, g.status === 'final' && g.homeScore != null && g.awayScore != null ? gradeEntry({ ...e, frozen: true }, g.homeScore, g.awayScore, nowIso) : e);
    }
    cards.push(card);
  }
}
// Finished while the job was not looking (for example after an outage): look the result up by id.
for (const e of byId.values()) {
  if (e.result || now - Date.parse(e.start) < 5 * 36e5 || cards.some((c) => c.id === e.id)) continue;
  try {
    const c = (await fetchSummary(e.league, e.id))?.header?.competitions?.[0];
    if (!c?.status?.type?.completed || /POSTPONED|CANCELED/.test(c.status.type.name)) continue;
    const sc = (s: string) => Number(c.competitors.find((x: { homeAway: string }) => x.homeAway === s)?.score);
    if (Number.isFinite(sc('home')) && Number.isFinite(sc('away'))) byId.set(e.id, gradeEntry({ ...e, frozen: true }, sc('home'), sc('away'), nowIso));
  } catch (x) { console.error('late grade', e.id, (x as Error).message); }
}

function writeSim(id: string): { joint: Joint; summary: GameSim['summary'] } | null {
  const s = sims[id];
  if (!s) return null;
  const r = runSim(s.base, s.seed);
  simulated++;
  const { base, ...rest } = s;
  const file: GameSim = { ...rest, live: base, summary: r.summary, joint: r.joint };
  writeFileSync(`${OUT}/games/${id}.json`, JSON.stringify(file));
  return r;
}
function why(g: Game, s: SavedSim): string {
  const m = s.modelHome - s.modelAway;
  if (Math.abs(m) < 0.75) return 'The model sees this as close to even.';
  const fav = m > 0 ? g.home : g.away, sign = m > 0 ? 1 : -1;
  const top = s.factors.map((f) => ({ l: f.label.toLowerCase(), v: f.pts * sign })).filter((f) => f.v >= 0.5).sort((a, b) => b.v - a.v).slice(0, 2);
  return `The model makes the ${fav.short} ${Math.abs(m).toFixed(1)} points better${top.length ? `, mostly from ${top.map((t) => `${t.l} (+${t.v.toFixed(1)})`).join(' and ')}` : ''}.`;
}

// ---------- 5. Write ----------
cards.sort((a, b) => Date.parse(a.start) - Date.parse(b.start) || (a.id < b.id ? -1 : 1));
const keep = new Set(cards.map((c) => c.id));
for (const id of Object.keys(sims)) if (!keep.has(id)) delete sims[id];
const index: Index = { updatedAt: nowIso, games: cards, weights, feeds, credits: { remaining: oddsState.remaining, asOf: oddsState.asOf, enabled: !!KEY } };
const entries = [...byId.values()].sort((a, b) => Date.parse(b.start) - Date.parse(a.start));
for (const [f, v] of Object.entries({ 'index.json': index, 'sims.json': sims, 'ledger.json': entries, 'odds.json': oddsState })) writeFileSync(`${STATE}/${f}`, JSON.stringify(v));
writeFileSync(`${OUT}/index.json`, JSON.stringify(index));
writeFileSync(`${OUT}/results.json`, JSON.stringify({ updatedAt: nowIso, entries: entries.filter((e) => e.frozen) }));
console.log(`games ${cards.length}, simulated ${simulated}, ledger ${entries.length}, graded ${entries.filter((e) => e.result).length}`);
for (const f of feeds) console.log(f.ok ? 'ok  ' : 'FAIL', f.name, f.note ?? '');
if (!slates.nfl && !slates.nba && !prevIndex) process.exit(1);
