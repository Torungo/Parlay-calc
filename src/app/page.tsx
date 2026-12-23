'use client';
import { useMemo, useState } from 'react';
import { useApp } from '@/components/Provider';
import { GameCard } from '@/components/GameCard';
import { Empty, Tabs } from '@/components/bits';
import { day } from '@/lib/client/format';
import type { BookId, GameCard as G, League } from '@/lib/types';

export default function Games() {
  const { games, index, error, book, setBook, liveError, liveAt } = useApp();
  const [lg, setLg] = useState<'all' | League>('all');
  const list = useMemo(() => games.filter((g) => lg === 'all' || g.league === lg), [games, lg]);
  const live = list.filter((g) => g.status === 'live');
  const next = list.filter((g) => g.status === 'pre' || g.status === 'postponed');
  const done = list.filter((g) => g.status === 'final').sort((a, b) => Date.parse(b.start) - Date.parse(a.start));
  const days = useMemo(() => { const m = new Map<string, G[]>(); for (const g of next) { const d = day(g.start); m.set(d, [...(m.get(d) ?? []), g]); } return [...m]; }, [next]);
  const grid = (gs: G[]) => <div className="grid gap-4 xl:grid-cols-2">{gs.map((g) => <GameCard key={g.id} g={g} />)}</div>;
  return (
    <>
      <h1 className="head max-w-[22ch] text-[2.1rem] leading-[1.02] sm:text-5xl">Every game, played 100,000 times</h1>
      <p className="mt-2 max-w-prose text-[17px] text-fog">The small chart on each card shows where those games landed: away wins on the left, home wins on the right. The dashed line is the sportsbook&rsquo;s spread.</p>
      <div className="mt-5 flex flex-wrap items-center justify-between gap-3">
        <Tabs label="League" value={lg} onChange={setLg} options={[{ v: 'all', l: 'All' }, { v: 'nfl', l: 'NFL' }, { v: 'nba', l: 'NBA' }]} />
        <Tabs<BookId> label="Sportsbook" value={book} onChange={setBook} options={[{ v: 'draftkings', l: 'DraftKings' }, { v: 'fanduel', l: 'FanDuel' }]} />
      </div>
      {book === 'fanduel' && index && !index.games.some((g) => g.odds.fanduel) && <p className="mt-3 text-[15px] text-lamp">No FanDuel odds are saved yet. They come from The Odds API, which {index.credits.enabled ? 'has not returned any for these games' : 'is not connected yet'}.</p>}
      {!index && !error && <div className="mt-6 grid gap-4 xl:grid-cols-2" aria-busy="true" aria-label="Loading games">{[0, 1, 2, 3].map((i) => <div key={i} className="skeleton h-64 rounded-lg" />)}</div>}
      {live.length > 0 && <section className="mt-8"><h2 className="head mb-1 text-3xl">Live now</h2><p className="mb-3 text-[15px] text-fog">{liveError ? 'Live scores are not loading. The last saved score is shown.' : 'Scores refresh every 30 seconds, and all 100,000 games rerun from the current score.'}{liveAt ? '' : ''}</p>{grid(live)}</section>}
      {index && <section className="mt-8"><h2 className="head mb-3 text-3xl">Upcoming</h2>
        {!days.length ? <Empty title="No upcoming games">{lg === 'all' ? 'Neither league' : `The ${lg.toUpperCase()}`} has games in the next few days.</Empty>
          : days.map(([d, gs]) => <div key={d} className="mb-7"><h3 className="mb-2 text-[17px] font-semibold text-lamp">{d}</h3>{grid(gs)}</div>)}
      </section>}
      {done.length > 0 && <section className="mt-8"><h2 className="head mb-3 text-3xl">Final</h2>{grid(done)}</section>}
    </>
  );
}
