'use client';
import { useEffect, useMemo, useState } from 'react';
import { useApp, type SavedParlay } from '@/components/Provider';
import { Badge, Btn, Empty, Mark, Problem, Tabs } from '@/components/bits';
import { Calibration } from '@/components/Charts';
import { Numbers } from '@/components/Slip';
import bt from '@/data/backtest.json';
import weights from '@/data/weights.json';
import { day, money, pct, stamp } from '@/lib/client/format';
import { gradeParlay, gradePick, picksOf } from '@/lib/grade';
import { brier, calibration, pairs, tally, type Backtest, type Tally } from '@/lib/metrics';
import { decimalToAmerican, fmtAmerican } from '@/lib/odds';
import { fmtLine } from '@/lib/parlay';
import type { LedgerEntry, League } from '@/lib/types';

const B = bt as Backtest;
const rec = (t: Tally) => `${t.hit} hit, ${t.miss} missed${t.push ? `, ${t.push} pushed` : ''}`;

export default function Results() {
  const { results, resultsError, loadResults } = useApp();
  const [lg, setLg] = useState<'all' | League>('all');
  const [show, setShow] = useState(20);
  useEffect(() => { loadResults(); }, [loadResults]);
  const all = results?.entries ?? [];
  const done = useMemo(() => all.filter((e) => e.result && (lg === 'all' || e.league === lg)), [all, lg]);
  return (
    <>
      <h1 className="head text-[2.1rem] leading-tight sm:text-5xl">Results</h1>
      <p className="mt-1 max-w-prose text-[17px] text-fog">Every prediction is frozen at the start time and graded against the real score, misses included.</p>
      <Saved all={all} />
      <section className="mt-10">
        <div className="mb-3 flex flex-wrap items-center justify-between gap-3"><h2 className="head text-3xl">Season record</h2><Tabs label="League" value={lg} onChange={(v) => { setLg(v); setShow(20); }} options={[{ v: 'all', l: 'All' }, { v: 'nfl', l: 'NFL' }, { v: 'nba', l: 'NBA' }]} /></div>
        {resultsError && !results ? <Problem title="Results could not be loaded" retry={loadResults}>The results file is {resultsError}.</Problem>
          : !results ? <div className="skeleton h-40 rounded-lg" aria-busy="true" />
          : !done.length ? <Empty title="No graded games yet">The site freezes a prediction when each game starts and grades it after the final. The first ones appear here once games it has predicted finish. Until then, the backtest below shows how the same model did on past games.</Empty>
          : <><Record done={done} /><Finished done={done.slice(0, show)} />{done.length > show && <Btn className="mt-3" onClick={() => setShow(show + 40)}>Show more games</Btn>}</>}
      </section>
      <Tested />
    </>
  );
}

function Record({ done }: { done: LedgerEntry[] }) {
  const row = (m: 'ml' | 'spread' | 'total', l: string) => {
    const t = tally(done.map((e) => (m === 'ml' ? e.result!.winner : e.result![m]))), n = t.hit + t.miss, d = pairs(done, m, 'final'), k = pairs(done, m, 'market');
    return <tr key={m} className="border-t border-seam"><td className="py-2.5 font-semibold">{l}</td><td>{rec(t)}</td><td>{n ? pct(t.hit / n, 1) : '\u2013'}</td><td>{d.length ? brier(d).toFixed(3) : '\u2013'}</td><td>{k.length ? brier(k).toFixed(3) : '\u2013'}</td><td>{n}</td></tr>;
  };
  const cal = calibration(pairs(done, 'ml', 'final'), 0.1);
  return (
    <>
      <div className="overflow-x-auto"><table className="w-full min-w-[38rem] text-left text-[15px]"><thead className="text-fog"><tr><th className="py-1 font-normal">Bet type</th><th className="font-normal">Record</th><th className="font-normal">Hit rate</th><th className="font-normal">Brier score</th><th className="font-normal">Market Brier</th><th className="font-normal">Games</th></tr></thead><tbody>{row('ml', 'Winner')}{row('spread', 'Spread')}{row('total', 'Total')}</tbody></table></div>
      <p className="mt-2 max-w-prose text-sm text-fog">Brier score measures how far the percentages were from what happened. Lower is better, and always saying 50% scores 0.250.{done.length < 100 && ` With only ${done.length} ${done.length === 1 ? 'game' : 'games'}, these numbers are mostly luck.`}</p>
      {done.length >= 20 && <div className="mt-6"><Calibration bins={cal} label={`Winner predictions, ${done.length} games`} /></div>}
    </>
  );
}

function Finished({ done }: { done: LedgerEntry[] }) {
  return (
    <ul className="mt-6 divide-y divide-seam border-y border-seam">{done.map((e) => {
      const r = e.result!, p = picksOf(e), side = (s: string) => (s === 'home' ? e.home.abbr : e.away.abbr);
      const cell = (name: string, pick: string | null, g: LedgerEntry['result'] extends infer _ ? Parameters<typeof Mark>[0]['g'] : never, pr: number | null) => (
        <div className="min-w-0"><p className="text-sm text-fog">{name}</p><p className="truncate text-[15px]">{pick ?? 'No line saved'}{pr != null && <span className="text-fog"> {pct(pr)}</span>}</p>{pick && <Mark g={g} />}</div>
      );
      return (
        <li key={e.id} className="grid gap-x-6 gap-y-2 py-3.5 md:grid-cols-[17rem_1fr]">
          <div>
            <div className="flex items-center gap-2"><Badge t={e.away} size="sm" /><span className="num text-2xl">{r.away}</span><span className="px-1 text-fog">at</span><Badge t={e.home} size="sm" /><span className="num text-2xl">{r.home}</span></div>
            <p className="mt-1 text-sm text-fog">{day(e.start)}. Predicted {e.away.abbr} {Math.round(e.projAway)}, {e.home.abbr} {Math.round(e.projHome)}</p>
          </div>
          <div className="grid grid-cols-3 gap-3">
            {cell('Winner', `${side(p.ml.side)}`, r.winner, Math.max(e.ml.final, 1 - e.ml.final))}
            {cell('Spread', p.spread && `${side(p.spread.side)} ${fmtLine(p.spread.line!)}`, r.spread, e.spread && Math.max(e.spread.final, 1 - e.spread.final))}
            {cell('Total', p.total && `${p.total.side === 'over' ? 'Over' : 'Under'} ${p.total.line}`, r.total, e.total && Math.max(e.total.final, 1 - e.total.final))}
          </div>
          <p className="text-sm text-fog md:col-span-2">Prediction saved {stamp(e.madeAt)}, before the start.</p>
        </li>
      );
    })}</ul>
  );
}

function Saved({ all }: { all: LedgerEntry[] }) {
  const { saved, removeSaved, games } = useApp();
  const finals = useMemo(() => {
    const m = new Map<string, { h: number; a: number }>();
    for (const e of all) if (e.result) m.set(e.id, { h: e.result.home, a: e.result.away });
    for (const g of games) if (g.status === 'final' && g.homeScore != null && g.awayScore != null) m.set(g.id, { h: g.homeScore, a: g.awayScore });
    return m;
  }, [all, games]);
  if (!saved.length) return null;
  const card = (s: SavedParlay) => {
    const g = s.legs.map((l) => { const f = finals.get(l.gameId); return { l, f, grade: f ? gradePick(l.sel, f.h, f.a) : null }; });
    const st = gradeParlay(g.map((x) => ({ dec: x.l.dec, grade: x.grade })));
    const single = new Set(s.legs.map((l) => l.gameId)).size === s.legs.length;
    const dec = st.status === 'hit' ? (single ? st.payout : s.dec) : 0;
    return (
      <article key={s.id} className="rounded-lg border border-seam bg-field p-4">
        <div className="flex items-start justify-between gap-3"><div><h3 className="head text-2xl">{s.legs.length} legs, {fmtAmerican(decimalToAmerican(s.dec))}</h3><p className="text-sm text-fog">Saved {stamp(s.savedAt)}</p></div>
          <p className="text-right">{st.status === 'open' ? <span className="font-semibold">Open, {g.filter((x) => x.grade).length} of {g.length} graded</span> : <Mark g={st.status} />}{st.status === 'hit' && <span className="block text-sm text-fog">${s.stake} would have paid {money(s.stake * dec)}{s.estimate ? ' (estimate)' : ''}</span>}{st.status === 'miss' && <span className="block text-sm text-fog">${s.stake} would have been lost</span>}</p></div>
        <ul className="my-2 divide-y divide-seam">{g.map(({ l, f, grade }) => <li key={l.key} className="flex items-center justify-between gap-3 py-2 text-[15px]"><span><span className="font-semibold">{l.label}</span> <span className="text-fog">{l.matchup}, {fmtAmerican(l.american)}{f && `, ${f.a}\u2013${f.h}`}</span></span>{grade ? <Mark g={grade} /> : <span className="text-fog">Not final</span>}</li>)}</ul>
        {st.status === 'open' && <Numbers stake={s.stake} m={{ legs: s.legs, dec: s.dec, american: decimalToAmerican(s.dec), p: s.p, breakEven: 1 / s.dec, evPer100: 100 * (s.p * s.dec - 1), estimate: s.estimate }} />}
        <Btn kind="quiet" className="mt-1 px-0" onClick={() => removeSaved(s.id)}>Delete</Btn>
      </article>
    );
  };
  return <section className="mt-8"><h2 className="head text-3xl">Your saved parlays</h2><p className="mb-3 text-[15px] text-fog">Kept in this browser only.</p><div className="grid gap-4 xl:grid-cols-2">{saved.map(card)}</div></section>;
}

function Tested() {
  const [l, setL] = useState<League>('nfl');
  const d = B[l];
  return (
    <section className="mt-12 border-t border-seam pt-8">
      <div className="flex flex-wrap items-center justify-between gap-3"><h2 className="head text-3xl">How good is the model?</h2><Tabs label="Backtest league" value={l} onChange={setL} options={[{ v: 'nfl', l: 'NFL' }, { v: 'nba', l: 'NBA' }]} /></div>
      <p className="mt-2 max-w-prose text-[17px]">{l === 'nfl'
        ? `On ${d.games.toLocaleString()} games it had never seen (${d.test}), the model missed the final margin by ${d.marginRmse.model.toFixed(1)} points on a typical night. The closing line missed by ${d.marginRmse.market!.toFixed(1)}. The market is better, so it gets most of the weight here. On spreads and totals the model alone did no better than a coin flip against the closing line.`
        : `On ${d.games.toLocaleString()} games it had never seen (${d.test}), the model missed the final margin by ${d.marginRmse.model.toFixed(1)} points on a typical night. No free archive of old NBA odds was used, so the comparison with the market starts with the odds this site saves from now on.`}</p>
      <div className="mt-5 overflow-x-auto"><table className="w-full min-w-[36rem] text-left text-[15px]"><thead className="text-fog"><tr><th className="py-1 font-normal">Test games, lower is better</th><th className="font-normal">Games</th><th className="font-normal">Model</th>{l === 'nfl' && <><th className="font-normal">Closing line</th><th className="font-normal">Final blend</th></>}</tr></thead>
        <tbody>{d.blocks.flatMap((b) => (['brier', 'logLoss'] as const).map((k) => <tr key={b.label + k} className="border-t border-seam"><td className="py-2">{b.label}, {k === 'brier' ? 'Brier score' : 'log loss'}</td><td>{b.n.toLocaleString()}</td><td>{b.model[k].toFixed(3)}</td>{l === 'nfl' && <><td>{b.market![k].toFixed(3)}</td><td>{b.final![k].toFixed(3)}</td></>}</tr>))}
          <tr className="border-t border-seam text-fog"><td className="py-2">For scale: always giving the home team its usual win rate</td><td /><td colSpan={3}>Brier {d.coin.brier.toFixed(3)}, log loss {d.coin.logLoss.toFixed(3)}</td></tr></tbody></table></div>
      <div className="mt-8 flex flex-wrap gap-10"><Calibration bins={d.modelBins} label={`Model alone, ${d.games.toLocaleString()} games`} />{d.finalBins && <Calibration bins={d.finalBins} label="Final blend with the market" />}</div>
      <div className="mt-8 grid max-w-4xl gap-x-10 gap-y-6 md:grid-cols-2">
        <div><h3 className="font-bold">What 100,000 runs does and doesn&rsquo;t do</h3><p className="mt-1 text-fog">Running a game 100,000 times shrinks the random noise in the simulation to about &plusmn;0.3 percentage points. It does nothing about wrong inputs. If a team&rsquo;s rating is off or an injury is missing, all 100,000 runs share that mistake.</p></div>
        <div><h3 className="font-bold">How the test worked</h3><p className="mt-1 text-fog">Ratings were rebuilt before every game from earlier games only. Settings were chosen on {d.tune} and then left alone. Two shortcuts: past games used the {l === 'nfl' ? 'actual starting quarterbacks and measured weather' : 'actual list of who played'}, which you would only know close to the start.{l === 'nfl' && ' Two small inputs did overlap the test seasons: how often drives end in each result (2021 to 2025) and the points given to non-quarterback injuries.'}</p></div>
        <div><h3 className="font-bold">The blend</h3><p className="mt-1 text-fog">On this site the market gets {pct(weights[l].ml)} of the weight on winners, {pct(weights[l].spread)} on spreads and {pct(weights[l].total)} on totals. {l === 'nfl' ? `That was chosen for the lowest error over every season since 2015. The test scores above used ${pct(d.testWeights!.ml)}, ${pct(d.testWeights!.spread)} and ${pct(d.testWeights!.total)}, chosen without looking at the test games.` : 'Those are borrowed from the NFL test until enough NBA games with saved odds are graded.'}</p></div>
        <div><h3 className="font-bold">Range check</h3><p className="mt-1 text-fog">The 10th to 90th percentile margin range should hold 80% of real results. It held {pct(d.coverage, 1)}.</p></div>
      </div>
    </section>
  );
}
