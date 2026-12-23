'use client';
import Link from 'next/link';
import { useApp } from './Provider';
import { Badge } from './bits';
import { Spark } from './Charts';
import { pair } from '@/lib/client/colors';
import { pct, stamp, time } from '@/lib/client/format';
import { fmtAmerican } from '@/lib/odds';
import { fmtLine, legsOf, type Leg } from '@/lib/parlay';
import { BOOK_NAME, type GameCard as G } from '@/lib/types';

function OddsBtn({ l, top, off }: { l: Leg | undefined; top: string | null; off: boolean }) {
  const { toggle, has } = useApp();
  if (!l) return <span className="flex min-h-12 items-center justify-center rounded-md border border-seam/50 text-sm text-fog" aria-label="No price">{'\u2013'}</span>;
  const on = has(l.key);
  return (
    <button type="button" disabled={off} aria-pressed={on} aria-label={`${l.label}, ${l.matchup}, ${fmtAmerican(l.american)}`} onClick={() => toggle(l)}
      className={`flex min-h-12 flex-col items-center justify-center rounded-md border px-1 leading-tight ${on ? 'border-lime bg-lime text-night' : 'border-seam bg-night/60 hover:border-fog'} disabled:opacity-60`}>
      {top && <span className="whitespace-nowrap text-[15px] font-bold max-sm:[font-stretch:88%]">{top}</span>}
      <span className={top ? `text-[13px] ${on ? 'text-night/80' : 'text-fog'}` : 'text-[15px] font-bold'}>{fmtAmerican(l.american)}</span>
    </button>
  );
}

export function GameCard({ g }: { g: G }) {
  const { book, live, now, liveAt } = useApp();
  const c = pair(g.home, g.away);
  const o = g.odds[book], p = g.priced[book];
  const legs = new Map(legsOf(g, book).map((l) => [`${l.sel.market}:${l.sel.side}`, l]));
  const started = g.status !== 'pre' || Date.parse(g.start) <= now;
  const lv = g.status === 'live' ? live[g.id]?.summary : undefined;
  const over = g.status === 'final';
  const home = lv ? lv.homeWin + lv.tie / 2 : p ? p.ml.final : g.sim ? g.sim.homeWin + g.sim.tie / 2 : null;
  const proj = lv ? { h: lv.meanHome, a: lv.meanAway } : g.sim ? { h: g.sim.projHome, a: g.sim.projAway } : null;
  const row = (side: 'away' | 'home') => {
    const t = g[side], sc = side === 'home' ? g.homeScore : g.awayScore, other = side === 'home' ? g.awayScore : g.homeScore;
    const won = over && sc != null && other != null && sc > other;
    return (
      <>
        <div className="flex min-w-0 items-center gap-2 sm:gap-2.5">
          <Badge t={t} />
          <div className="min-w-0"><p className={`truncate text-[17px] leading-tight max-sm:[font-stretch:80%] ${over && !won ? 'text-fog' : 'font-bold'}`}>{t.short}</p>{t.record && <p className="text-sm text-fog">{t.record}</p>}</div>
          {g.status !== 'pre' && sc != null && <span className={`num ml-auto pr-2 text-[2rem] leading-none ${over && !won ? 'text-fog' : ''}`}>{sc}</span>}
        </div>
        {over ? null : <>
          <OddsBtn off={started} l={legs.get(`spread:${side}`)} top={o?.spread ? fmtLine(side === 'home' ? o.spread.line : 0 - o.spread.line) : null} />
          <OddsBtn off={started} l={legs.get(`total:${side === 'away' ? 'over' : 'under'}`)} top={o?.total ? `${side === 'away' ? 'O' : 'U'} ${o.total.line}` : null} />
          <OddsBtn off={started} l={legs.get(`ml:${side}`)} top={null} />
        </>}
      </>
    );
  };
  return (
    <article className="relative overflow-hidden rounded-lg border border-seam bg-field" style={{ backgroundImage: `linear-gradient(100deg, ${c.away}2e, transparent 38%, transparent 62%, ${c.home}2e)` }}>
      <div className="flex items-center justify-between gap-3 px-4 pt-3 text-[15px]">
        {g.status === 'live' ? <span className="flex items-center gap-2 font-bold"><span className="pulse size-2.5 rounded-full bg-lime" aria-hidden />Live, {g.detail}</span>
          : <span className="font-semibold">{g.status === 'final' ? g.detail : g.status === 'postponed' ? 'Postponed' : started ? 'Starting' : time(g.start)}</span>}
        <span className="truncate text-fog">{g.league.toUpperCase()}{g.status === 'live' && g.situation ? `, ${g.situation}` : ''}</span>
      </div>
      <div className={`grid items-center gap-1 px-3 pt-3 sm:gap-1.5 sm:px-4 ${over ? 'grid-cols-1' : 'grid-cols-[minmax(0,1fr)_3.6rem_3.75rem_3.4rem] sm:grid-cols-[minmax(0,1fr)_4.1rem_4.1rem_4.1rem]'}`}>
        {!over && <><span /><span className="text-center text-sm text-fog">Spread</span><span className="text-center text-sm text-fog">Total</span><span className="text-center text-sm text-fog">Winner</span></>}
        {row('away')}
        {row('home')}
      </div>
      {g.sim && home != null && proj ? (
        <Link href={`/game?id=${g.id}`} className="group mt-3 block px-4 pb-3" aria-label={`${g.away.name} at ${g.home.name}: full simulation`}>
          {!lv && <Spark id={`${g.id}${g.sim.simulatedAt}`} spark={g.sim.spark} home={c.home} away={c.away} line={o?.spread?.line ?? null} />}
          <div className="mt-1 flex h-2 gap-0.5 overflow-hidden rounded-full"><div className="bar" style={{ width: `${(1 - home) * 100}%`, background: c.away }} /><div className="flex-1" style={{ background: c.home }} /></div>
          <div className="mt-1.5 flex items-baseline justify-between gap-2">
            <span className="whitespace-nowrap"><span className="num text-2xl">{pct(1 - home)}</span> <span className="text-sm text-fog">{g.away.abbr}</span></span>
            <span className="text-center text-sm text-fog"><span className={over ? '' : 'max-sm:sr-only'}>{over ? 'Pregame pick' : 'Projected'} </span><span className="text-chalk">{g.away.abbr} {Math.round(proj.a)}, {g.home.abbr} {Math.round(proj.h)}</span></span>
            <span className="whitespace-nowrap"><span className="text-sm text-fog">{g.home.abbr}</span> <span className="num text-2xl">{pct(home)}</span></span>
          </div>
          <p className="mt-2 flex justify-between gap-3 text-sm text-fog"><span>{lv ? `100,000 runs from ${stamp(liveAt)}` : o ? `${BOOK_NAME[book]} odds as of ${stamp(o.asOf)}` : `No ${BOOK_NAME[book]} odds saved`}</span><span className="text-chalk underline decoration-seam underline-offset-4 group-hover:decoration-chalk">Full simulation</span></p>
        </Link>
      ) : <p className="px-4 pb-4 pt-3 text-[15px] text-fog">{over ? 'No prediction was saved before this game.' : 'Not simulated yet.'}{!over && o ? ` ${BOOK_NAME[book]} odds as of ${stamp(o.asOf)}.` : ''}</p>}
    </article>
  );
}
