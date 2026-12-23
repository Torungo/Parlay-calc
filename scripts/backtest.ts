/**
 * Walk-forward backtest. For every past game, ratings are rebuilt from earlier games only, then the real
 * simulation engine is used.
 * Usage: tsx scripts/backtest.ts <nfl|nba> <dataDir> <fromSeason> <toSeason> <out.json> [sims]
 */
import { existsSync, readFileSync, writeFileSync } from 'node:fs';
import { nflBase, runSim } from '../src/lib/pipeline';
import { noPush, probOf } from '../src/lib/engine/joint';
import { hashSeed } from '../src/lib/rng';
import { devigTwoWay } from '../src/lib/odds';
import { addTeamEpa, readNflGames, readQbGames, type QbRow } from '../src/lib/ratings/nfl-data';
import { buildNfl, injuryPoints, nflTeam, predictNfl, QbBook } from '../src/lib/ratings/nfl';
import { enrich, readNbaGames, readPlayers, setOvertimes, type NbaRaw, type PlayerGame } from '../src/lib/ratings/nba-data';
import { buildNba, predictNba } from '../src/lib/ratings/nba';
import { parseCsv } from '../src/lib/csv';
import type { Row } from './backtest-types';

const [league, dir, a, b, out, simsArg] = process.argv.slice(2);
const from = +a, to = +b, sims = simsArg ? +simsArg : 100_000;
const read = (f: string) => readFileSync(`${dir}/${f}`, 'utf8');
const rows: Row[] = [];
const r4 = (x: number) => Math.round(x * 1e4) / 1e4;

if (league === 'nfl') {
  const games = readNflGames(read('games.csv'), from - 2);
  const qb: QbRow[] = [];
  const inj = new Map<string, string[]>();
  for (let y = from - 2; y <= to; y++) {
    addTeamEpa(games, read(`tw_${y}.csv`));
    qb.push(...readQbGames(read(`pw_${y}.csv`)));
    if (!existsSync(`${dir}/inj_${y}.csv`)) continue;
    for (const r of parseCsv(read(`inj_${y}.csv`), ['season', 'week', 'team', 'position', 'report_status'] as const)) {
      if (!/Out|Doubtful/.test(r.report_status)) continue;
      const k = `${r.season}_${+r.week}_${nflTeam(r.team)}`;
      const l = inj.get(k);
      if (l) l.push(r.position);
      else inj.set(k, [r.position]);
    }
  }
  const book = new QbBook(qb);
  for (let s = from; s <= to; s++) {
    for (let w = 1; w <= 22; w++) {
      const gs = games.filter((g) => g.season === s && g.week === w && g.hs != null && g.as != null);
      if (!gs.length) continue;
      const m = buildNfl(games, book, s, w);
      for (const g of gs) {
        const p = predictNfl(m, { ...g, hInj: injuryPoints(inj.get(`${s}_${w}_${g.home}`) ?? []), aInj: injuryPoints(inj.get(`${s}_${w}_${g.away}`) ?? []) });
        const { joint, summary } = runSim(nflBase(p.home, p.away, g.type !== 'REG'), hashSeed(g.id), undefined, sims);
        rows.push({
          id: g.id, season: s, m: g.hs! - g.as!, t: g.hs! + g.as!, pm: r4(p.home - p.away), pt: r4(p.home + p.away),
          p: r4(noPush(probOf(joint, { market: 'ml', side: 'home' }))),
          mk: g.hml != null && g.aml != null ? r4(devigTwoWay(g.hml, g.aml)[0]) : null,
          line: g.spread,
          cov: g.spread == null ? null : r4(noPush(probOf(joint, { market: 'spread', side: 'home', line: g.spread }))),
          mcov: g.sho != null && g.sao != null ? r4(devigTwoWay(g.sho, g.sao)[0]) : 0.5,
          tot: g.total,
          over: g.total == null ? null : r4(noPush(probOf(joint, { market: 'total', side: 'over', line: g.total }))),
          mover: g.oo != null && g.uo != null ? r4(devigTwoWay(g.oo, g.uo)[0]) : 0.5,
          lo: summary.range.margin[0], hi: summary.range.margin[1],
        });
      }
    }
  }
} else {
  const raw: NbaRaw[] = [], pl: PlayerGame[] = [];
  for (let y = from - 1; y <= to; y++) {
    raw.push(...readNbaGames(read(`team_box_${y}.csv`)));
    pl.push(...readPlayers(read(`player_box_${y}.csv`)));
  }
  const n = new Map<string, number>();
  for (const g of raw) n.set(g.home, (n.get(g.home) ?? 0) + 1);
  const real = raw.filter((g) => (n.get(g.home) ?? 0) > 40 && (n.get(g.away) ?? 0) > 40).sort((x, y) => x.day - y.day);
  setOvertimes(real, pl);
  const { games } = enrich(real, pl);
  let m = buildNba(games, from, games[0].day), d = -1;
  for (const g of games) {
    if (g.season < from) continue;
    if (g.day !== d) { d = g.day; m = buildNba(games, g.season, g.day); }
    const p = predictNba(m, g);
    const { summary } = runSim({ league: 'nba', pace: p.pace, pppHome: p.pppHome, pppAway: p.pppAway, playoffs: false }, hashSeed(g.id), undefined, sims);
    rows.push({
      id: g.id, season: g.season, m: g.hs - g.as, t: g.hs + g.as, pm: r4(p.home - p.away), pt: r4(summary.meanHome + summary.meanAway),
      p: r4(summary.homeWin), mk: null, line: null, cov: null, mcov: null, tot: null, over: null, mover: null,
      lo: summary.range.margin[0], hi: summary.range.margin[1],
    });
  }
}
writeFileSync(out, JSON.stringify(rows));
console.log(league, rows.length, 'games written');
