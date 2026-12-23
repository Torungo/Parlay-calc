'use client';
import Link from 'next/link';
import { useSearchParams } from 'next/navigation';
import { Suspense, useEffect, useMemo, useState } from 'react';
import { loadGame, useApp } from '@/components/Provider';
import { Badge, Empty, Problem } from '@/components/bits';
import { Histogram, WinLine } from '@/components/Charts';
import { GameCard } from '@/components/GameCard';
import { checkpoints } from '@/lib/client/history';
import { liveSeed, liveState } from '@/lib/client/live';
import { pair } from '@/lib/client/colors';
import { day, pct, stamp, time } from '@/lib/client/format';
import { fairAmerican, fmtAmerican } from '@/lib/odds';
import { fmtLine } from '@/lib/parlay';
import { BOOK_NAME, type GameCard as G, type GameSim, type Injury, type Triple } from '@/lib/types';

export default function Page() {
  return <Suspense fallback={<div className="skeleton h-96 rounded-lg" />}><Detail /></Suspense>;
}

function Detail() {
  const id = useSearchParams().get('id') ?? '';
  const { games, index, error } = useApp();
  const g = games.find((x) => x.id === id);
  const [sim, setSim] = useState<GameSim | null>(null);
  const [err, setErr] = useState<string | null>(null);
  const [n, setN] = useState(0);
  const has = !!g?.sim;
  useEffect(() => { if (!has) return; setErr(null); loadGame(id).then(setSim).catch((e) => setErr((e as Error).message)); }, [id, has, n]);
  if (!index) return error ? null : <div className="skeleton h-96 rounded-lg" aria-busy="true" />;
  if (!g) return <Empty title="This game isn’t in the current window">Games stay here from a few days before kickoff until about two days after. Older ones are on <Link className="text-chalk underline underline-offset-4" href="/results">Results</Link>.</Empty>;
  return (
    <>
      <Link href="/" className="inline-flex min-h-11 items-center text-fog underline decoration-seam underline-offset-4 hover:text-chalk">All games</Link>
      <h1 className="head text-[2rem] leading-tight sm:text-4xl">{g.away.name} at {g.home.name}</h1>
      <p className="mb-4 text-fog">{day(g.start)}, {time(g.start)}{g.venue && `, ${g.venue}`}{g.city && `, ${g.city}`}</p>
      <div className="max-w-2xl"><GameCard g={g} /></div>
      {!g.sim ? <div className="mt-6"><Empty title="No simulation for this game">The ratings feed was not available before it started, so there is nothing real to show.</Empty></div>
        : err ? <div className="mt-6"><Problem title="The full simulation could not be loaded" retry={() => setN(n + 1)}>{err}</Problem></div>
        : !sim ? <div className="skeleton mt-6 h-80 rounded-lg" aria-busy="true" /> : <Body g={g} sim={sim} />}
    </>
  );
}

const Card = ({ title, sub, children }: { title: string; sub?: string; children: React.ReactNode }) => (
  <section className="border-t border-seam pt-5"><h2 className="head text-2xl">{title}</h2>{sub && <p className="mb-3 mt-0.5 max-w-prose text-[15px] text-fog">{sub}</p>}{children}</section>
);

function Body({ g, sim }: { g: G; sim: GameSim }) {
  const { book, live, liveAt } = useApp();
  const c = pair(g.home, g.away);
  const lv = g.status === 'live' ? live[g.id] : undefined;
  const s = lv?.summary ?? sim.summary;
  const o = g.odds[book], p = g.priced[book];
  const line = o?.spread?.line ?? null, tot = o?.total?.line ?? null;
  const by = (m: number) => (m === 0 ? 'Tied' : `${m > 0 ? g.home.abbr : g.away.abbr} by ${Math.abs(m)}`);
  const tStep = g.league === 'nba' ? 2 : 1;
  const tDist = useMemo(() => s.total, [s]);
  return (
    <div className="mt-8 flex flex-col gap-9">
      <Card title="Final margin" sub={lv ? `All 100,000 games restarted from the score at ${stamp(liveAt)}.` : `Bars show how many of the ${s.n.toLocaleString()} simulated games ended with each margin. This is the model alone, before it is blended with the market.`}>
        <Histogram id={`m${lv?.key ?? sim.inputsHash}`} title={`Histogram of simulated margins for ${g.away.name} at ${g.home.name}`} dist={s.margin} n={s.n} color={(v) => (v > 0 ? c.home : v < 0 ? c.away : '#dfe7f7')}
          mark={line != null && !lv ? { at: 0 - line, label: `${BOOK_NAME[book]} spread, ${line <= 0 ? `${g.home.abbr} ${fmtLine(line)}` : `${g.away.abbr} ${fmtLine(0 - line)}`}` } : null}
          axis={(v) => (v === 0 ? 'Tie' : String(Math.abs(v)))} describe={by} leftLabel={`${g.away.abbr} wins ${pct(s.awayWin, 1)}`} rightLabel={`${g.home.abbr} wins ${pct(s.homeWin, 1)}`} />
        <p className="mt-2 text-[15px]"><span className="text-fog">Most common margins: </span>{s.topMargins.map((m) => `${by(m.margin)} (${pct(m.p, 1)})`).join(', ')}</p>
      </Card>
      <Card title="Total points">
        <Histogram id={`t${lv?.key ?? sim.inputsHash}`} title="Histogram of simulated total points" dist={tDist} n={s.n} step={tStep} color={(v) => (tot != null && !lv && v < tot ? '#6f86b3' : '#ffd9a0')}
          mark={tot != null && !lv ? { at: tot, label: `${BOOK_NAME[book]} total, ${tot}` } : null} axis={String} describe={(v) => (tStep > 1 ? `${v} or ${v + 1} points` : `${v} points`)}
          leftLabel={p?.total && !lv ? `Under ${pct(1 - p.total.model, 1)}` : ''} rightLabel={p?.total && !lv ? `Over ${pct(p.total.model, 1)}` : ''} />
      </Card>
      <Card title="Score range" sub="Eight in ten simulated games land inside the 10th to 90th percentile range.">
        <div className="overflow-x-auto"><table className="w-full min-w-[26rem] text-left text-[15px]">
          <thead className="text-fog"><tr><th className="py-1.5 font-normal" /><th className="font-normal">Average</th><th className="font-normal">Middle</th><th className="font-normal">10th to 90th percentile</th></tr></thead>
          <tbody>{([[g.away.name, s.meanAway, s.medAway, s.range.away], [g.home.name, s.meanHome, s.medHome, s.range.home], ['Total', s.meanHome + s.meanAway, s.medTotal, s.range.total]] as const).map(([l, a, m, r]) => <tr key={l} className="border-t border-seam"><td className="py-2 font-semibold">{l}</td><td>{a.toFixed(1)}</td><td>{m}</td><td>{r[0]} to {r[1]}</td></tr>)}</tbody>
        </table></div>
      </Card>
      {g.status !== 'pre' && <History g={g} home={c.home} away={c.away} />}
      <Card title={lv ? 'Pregame: model against market' : 'Model against market'} sub={o ? `Market is the ${BOOK_NAME[book]} price with the sportsbook's margin taken out. Final blends the two, using the weight that did best in the backtest. Pushes are left out of these percentages.` : `No ${BOOK_NAME[book]} odds are saved for this game, so only the model is shown.`}>
        <Compare g={g} rows={[
          [`${g.home.short} win`, `${g.away.short} win`, p?.ml ?? { model: (sim.summary.homeWin) / (1 - sim.summary.tie), market: null, final: sim.summary.homeWin / (1 - sim.summary.tie), push: sim.summary.tie }],
          ...(p?.spread && o?.spread ? [[`${g.home.short} ${fmtLine(o.spread.line)}`, `${g.away.short} ${fmtLine(0 - o.spread.line)}`, p.spread] as [string, string, Triple]] : []),
          ...(p?.total && o?.total ? [[`Over ${o.total.line}`, `Under ${o.total.line}`, p.total] as [string, string, Triple]] : []),
        ]} />
        {o && <p className="mt-2 text-sm text-fog">{BOOK_NAME[book]} odds as of {stamp(o.asOf)}, from {o.source}.</p>}
      </Card>
      <Card title="Why the model leans this way" sub={`Before any market blending the model has it ${g.away.abbr} ${sim.modelAway}, ${g.home.abbr} ${sim.modelHome}. Here is what makes up that ${Math.abs(sim.modelHome - sim.modelAway).toFixed(1)} point gap.`}>
        <ul className="max-w-xl">{sim.factors.map((f) => {
          const max = Math.max(3, ...sim.factors.map((x) => Math.abs(x.pts)));
          return <li key={f.label} className="grid grid-cols-[6.5rem_1fr_7.5rem] items-center gap-3 border-b border-seam/60 py-2 text-[15px]">
            <span>{f.label}</span>
            <span className="relative h-2.5" aria-hidden><span className="absolute inset-y-[-3px] left-1/2 w-px bg-seam" /><span className="absolute inset-y-0 rounded-[2px]" style={f.pts >= 0 ? { left: '50%', width: `${(f.pts / max) * 50}%`, background: c.home } : { right: '50%', width: `${(-f.pts / max) * 50}%`, background: c.away }} /></span>
            <span className="text-right">{Math.abs(f.pts) < 0.05 ? 'Even' : `${f.pts > 0 ? g.home.abbr : g.away.abbr} +${Math.abs(f.pts).toFixed(1)}`}</span>
          </li>;
        })}</ul>
        <ul className="mt-3 max-w-prose list-disc pl-5 text-[15px] text-fog">{sim.notes.map((x) => <li key={x}>{x}</li>)}</ul>
        <p className="mt-3 text-sm text-fog">Inputs last changed {stamp(sim.simulatedAt)}.</p>
      </Card>
      <Card title="Injuries" sub={sim.injuries.asOf ? `ESPN report as of ${stamp(sim.injuries.asOf)}. "Counts for" is how many points the model takes away for that absence.` : 'The injury feed was unavailable at the last update, so none are included.'}>
        <div className="grid gap-6 sm:grid-cols-2"><Inj t={g.away} l={sim.injuries.away} /><Inj t={g.home} l={sim.injuries.home} /></div>
        {g.league === 'nfl' && <p className="mt-3 text-sm text-fog">A quarterback who is out is replaced in the ratings directly, so he shows under Quarterback above and not here.</p>}
      </Card>
    </div>
  );
}

function Compare({ rows }: { g: G; rows: [string, string, Triple][] }) {
  return (
    <div className="overflow-x-auto"><table className="w-full min-w-[30rem] text-left text-[15px]">
      <thead className="text-fog"><tr><th className="py-1.5 font-normal">Pick</th><th className="font-normal">Model</th><th className="font-normal">Market</th><th className="font-normal">Final</th><th className="font-normal">Fair odds</th><th className="font-normal">Push</th></tr></thead>
      <tbody>{rows.flatMap(([a, b, t]) => [[a, t.model, t.market, t.final], [b, 1 - t.model, t.market == null ? null : 1 - t.market, 1 - t.final]].map(([l, m, k, f], i) => (
        <tr key={String(l)} className={i ? 'border-t border-seam/50' : 'border-t border-seam'}><td className="py-2 font-semibold">{l as string}</td><td>{pct(m as number, 1)}</td><td>{k == null ? '\u2013' : pct(k as number, 1)}</td><td className="num text-xl">{pct(f as number, 1)}</td><td>{fmtAmerican(fairAmerican(f as number))}</td><td className="text-fog">{pct(t.push, 1)}</td></tr>
      )))}</tbody>
    </table></div>
  );
}

function Inj({ t, l }: { t: G['home']; l: Injury[] }) {
  return (
    <div><h3 className="mb-1 flex items-center gap-2 font-semibold"><Badge t={t} size="sm" />{t.short}</h3>
      {!l.length ? <p className="text-[15px] text-fog">Nobody listed.</p> : <ul>{l.map((i) => <li key={i.name} className="flex justify-between gap-3 border-t border-seam/60 py-1.5 text-[15px]"><span>{i.name} <span className="text-fog">{i.pos}, {i.status.toLowerCase()}{i.note && `, ${i.note.toLowerCase()}`}</span></span>{i.counted >= 0.1 && <span className="shrink-0 text-lamp">Counts for {i.counted.toFixed(1)}</span>}</li>)}</ul>}
    </div>
  );
}

function History({ g, home, away }: { g: G; home: string; away: string }) {
  const { runLive, live } = useApp();
  const [pts, setPts] = useState<{ t: number; label: string; p: number; score: string }[]>([]);
  const [state, setState] = useState<'loading' | 'ok' | 'none' | 'error'>('loading');
  // Refresh when the period changes or the game ends, not on every score.
  const phase = `${g.status}${g.period}`;
  useEffect(() => {
    let stop = false;
    (async () => {
      try {
        const cs = await checkpoints(g);
        if (stop) return;
        if (cs.length < 2 || !g.sim) { setState('none'); return; }
        const out: typeof pts = [];
        for (const c of cs) {
          const st = liveState(c.game);
          if (!st) continue;
          const d = await runLive({ key: `h${g.id}#${c.t}#${Math.random()}`, base: g.sim.live, seed: liveSeed(g, st), state: st });
          if (stop) return;
          out.push({ t: c.t, label: c.label, p: d.summary.homeWin + d.summary.tie / 2, score: `${g.away.abbr} ${c.away}, ${g.home.abbr} ${c.home}` });
          if (out.length > 1) { setPts([...out]); setState('ok'); }
        }
      } catch { if (!stop) setState((s) => (s === 'ok' ? s : 'error')); }
    })();
    return () => { stop = true; };
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [g.id, phase, runLive]);
  const lv = live[g.id];
  const all = useMemo(() => {
    if (g.status !== 'live' || !lv || !pts.length) return pts;
    const len = g.league === 'nba' ? 720 : 900, t = g.period <= 4 ? g.period * len - g.clockSecs : pts[pts.length - 1].t + 1;
    return t > pts[pts.length - 1].t ? [...pts, { t, label: g.detail, p: lv.summary.homeWin + lv.summary.tie / 2, score: `${g.away.abbr} ${g.awayScore}, ${g.home.abbr} ${g.homeScore}` }] : pts;
  }, [pts, lv, g]);
  return (
    <Card title="Win probability during the game" sub="Each point restarts 100,000 simulations from the real score and clock at that moment.">
      {state === 'loading' && <div className="skeleton h-56 rounded-lg" aria-busy="true" />}
      {state === 'none' && <p className="text-fog">Not enough play-by-play yet.</p>}
      {state === 'error' && <p className="text-miss">ESPN&rsquo;s play-by-play could not be loaded.</p>}
      {state === 'ok' && all.length > 1 && <WinLine pts={all} home={home} away={away} homeName={g.home.abbr} awayName={g.away.abbr} />}
    </Card>
  );
}
