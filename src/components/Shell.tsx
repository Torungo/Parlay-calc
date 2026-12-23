'use client';
import Link from 'next/link';
import { usePathname } from 'next/navigation';
import type { ReactNode } from 'react';
import { useApp } from './Provider';
import { SlipDrawer, SlipPanel } from './Slip';
import { Problem } from './bits';
import { stamp } from '@/lib/client/format';

const NAV = [['/', 'Games'], ['/parlays', 'Parlays'], ['/results', 'Results']] as const;

export function Shell({ children }: { children: ReactNode }) {
  const path = usePathname().replace(/\/$/, '') || '/';
  const { index, error, reload, now } = useApp();
  const age = index ? (now - Date.parse(index.updatedAt)) / 60000 : 0;
  const down = index?.feeds.filter((f) => !f.ok) ?? [];
  return (
    <div className="mx-auto flex min-h-dvh max-w-[90rem] flex-col px-4 pb-24 sm:px-6 lg:pb-8">
      <header className="flex flex-wrap items-center justify-between gap-x-6 gap-y-1 py-4">
        <Link href="/" className="head text-[1.7rem] leading-none">100K Sims</Link>
        <nav aria-label="Main" className="-mx-1 flex">
          {NAV.map(([h, l]) => { const on = path === h || (h === '/' && path === '/game'); return <Link key={h} href={h} aria-current={on ? 'page' : undefined} className={`flex min-h-11 items-center border-b-2 px-3 text-[17px] ${on ? 'border-lime font-bold' : 'border-transparent text-fog hover:text-chalk'}`}>{l}</Link>; })}
        </nav>
      </header>
      <div className="flex flex-1 gap-6">
        <main className="min-w-0 flex-1">
          {error && !index && <Problem title="Games could not be loaded" retry={reload}>The saved data file is {error}. Nothing is shown rather than guessing.</Problem>}
          {error && index && <p role="status" className="mb-4 text-[15px] text-lamp">Could not refresh. Showing data saved {stamp(index.updatedAt)}.</p>}
          {index && age > 100 && <p role="status" className="mb-4 text-[15px] text-lamp">The scheduled update is running late. Odds and predictions were last updated {stamp(index.updatedAt)}.</p>}
          {down.length > 0 && <details className="mb-4 text-[15px] text-lamp"><summary className="min-h-8">{down.length === 1 ? 'One data feed is' : `${down.length} data feeds are`} down. Last saved data is shown where there is any.</summary><ul className="mt-1 text-fog">{down.map((f) => <li key={f.name}>{f.name}: last worked {stamp(f.at)}{f.note ? ` (${f.note})` : ''}</li>)}</ul></details>}
          {children}
        </main>
        <SlipPanel />
      </div>
      <footer className="mt-12 border-t border-seam pt-5 text-[15px] text-fog">
        <p className="text-chalk">21+ where legal. Estimates, not guarantees.</p>
        <p className="mt-1">Gambling problem? Call or text the National Problem Gambling Helpline, <a className="text-chalk underline underline-offset-4" href="tel:18006973738">1-800-MY-RESET</a> (1-800-697-3738). Free, confidential, 24/7.</p>
        <p className="mt-3 max-w-prose">Information only. No bets are placed here and no money changes hands. {index && <>Updated {stamp(index.updatedAt)}. </>}{index?.credits.enabled && index.credits.remaining != null && <>Odds pulls left this month: {Math.floor(index.credits.remaining / 3)}. </>}Scores, injuries and DraftKings prices come from ESPN, play-by-play from nflverse, box scores from ESPN via sportsdataverse, weather from Open-Meteo.</p>
      </footer>
      <SlipDrawer />
    </div>
  );
}
