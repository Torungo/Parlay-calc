'use client';
import { useState } from 'react';
import { useApp } from './Provider';
import { Badge, Btn } from './bits';
import { fmtAmerican } from '@/lib/odds';
import { money, pct, stamp } from '@/lib/client/format';
import type { Leg, ParlayMath } from '@/lib/parlay';
import { BOOK_NAME } from '@/lib/types';

export function parlayText(m: ParlayMath, stake: number, book: string, asOf: string | null): string {
  return [
    `100K Sims parlay, ${m.legs.length} ${m.legs.length === 1 ? 'leg' : 'legs'}`,
    ...m.legs.map((l) => `- ${l.label} (${l.matchup}) ${fmtAmerican(l.american)}, hits ${pct(l.p)}`),
    `Odds ${fmtAmerican(m.american)}${m.estimate ? ' (estimate)' : ''}. $${stake} pays ${money(stake * m.dec)}.`,
    `Chance to hit ${pct(m.p, 1)}. Break-even ${pct(m.breakEven, 1)}. Expected ${m.evPer100 >= 0 ? 'profit' : 'loss'} per $100: ${money(Math.abs(m.evPer100))}.`,
    `${book} odds as of ${stamp(asOf)}. Estimates, not guarantees.`,
  ].join('\n');
}

export function Numbers({ m, stake }: { m: ParlayMath; stake: number }) {
  const neg = m.evPer100 < 0;
  return (
    <dl className="grid grid-cols-2 gap-x-4 gap-y-2.5">
      <div><dt className="text-sm text-fog">Combined odds</dt><dd className="num text-2xl">{fmtAmerican(m.american)}{m.estimate && <span className="ml-1.5 align-middle font-sans text-xs font-normal text-lamp" style={{ fontStretch: '100%' }}>estimate</span>}</dd></div>
      <div><dt className="text-sm text-fog">${stake} pays</dt><dd className="num text-2xl">{money(stake * m.dec)}</dd></div>
      <div><dt className="text-sm text-fog">Chance it hits</dt><dd className="num text-2xl">{pct(m.p, 1)}</dd></div>
      <div><dt className="text-sm text-fog">Break-even</dt><dd className="num text-2xl">{pct(m.breakEven, 1)}</dd></div>
      <div className="col-span-2 border-t border-seam pt-2.5">
        <dt className="text-sm text-fog">Expected result per $100</dt>
        <dd className={`font-semibold ${neg ? 'text-miss' : 'text-hit'}`}>{neg ? `Lose ${money(-m.evPer100)} on average` : `Gain ${money(m.evPer100)} on average`}</dd>
        {!neg && <dd className="mt-0.5 text-sm text-fog">Only if the model is right. In testing it did not beat closing lines, so don&rsquo;t count on this.</dd>}
      </div>
    </dl>
  );
}

export function LegRow({ l, right, started }: { l: Leg; right?: React.ReactNode; started?: boolean }) {
  return (
    <div className="flex items-center gap-2.5 py-2.5">
      <Badge size="sm" t={{ abbr: l.badge, color: l.team ? l.color : '#33476e', alt: l.team ? l.alt : '#33476e' }} />
      <div className="min-w-0 flex-1">
        <p className="truncate font-semibold leading-tight">{l.label}</p>
        <p className="text-sm text-fog">{l.matchup}, hits {pct(l.p)}{started && <span className="text-miss"> Game started</span>}</p>
      </div>
      <span className="num text-xl">{fmtAmerican(l.american)}</span>
      {right}
    </div>
  );
}

export function CopyBtn({ text }: { text: string }) {
  const [s, set] = useState('Copy');
  return <Btn onClick={() => { navigator.clipboard.writeText(text).then(() => set('Copied'), () => set('Copy failed')); setTimeout(() => set('Copy'), 1800); }}>{s}</Btn>;
}

export function StakeInput({ id }: { id: string }) {
  const { stake, setStake } = useApp();
  const [txt, setTxt] = useState<string | null>(null);
  return (
    <label htmlFor={id} className="flex items-center gap-2 text-sm text-fog">Stake
      <span className="flex min-h-11 items-center rounded-md border border-seam bg-night px-2.5 text-chalk">$<input id={id} inputMode="decimal" className="w-20 bg-transparent pl-1 outline-none" value={txt ?? String(stake)} onChange={(e) => { setTxt(e.target.value); const v = Number(e.target.value); if (v > 0 && v <= 100000) setStake(v); }} onBlur={() => setTxt(null)} /></span>
    </label>
  );
}

function Body({ idp }: { idp: string }) {
  const { slip, toggle, setSlip, math, mathError, stake, sameGame, setSameGame, notice, save, book, index, now } = useApp();
  const [savedMsg, setSavedMsg] = useState(false);
  const started = slip.filter((l) => Date.parse(l.start) <= now);
  const asOf = index?.games.find((g) => g.id === slip[0]?.gameId)?.odds[book]?.asOf ?? null;
  const noPrice = slip.filter((l) => index && !index.games.find((g) => g.id === l.gameId)?.odds[book]);
  return (
    <div className="flex flex-col gap-3">
      {notice && <p role="status" className="rounded-md bg-turf px-3 py-2 text-[15px] text-lamp">{notice}</p>}
      {!slip.length ? <p className="py-3 text-fog">Tap any odds to add a pick. Add two or more to see how often the whole parlay hits.</p> : (
        <div className="divide-y divide-seam">{slip.map((l) => (
          <LegRow key={l.key} l={l} started={Date.parse(l.start) <= now} right={<button type="button" aria-label={`Remove ${l.label}`} onClick={() => toggle(l)} className="flex size-10 items-center justify-center rounded text-fog hover:text-chalk">{'\u2715'}</button>} />
        ))}</div>
      )}
      <label className="flex min-h-11 items-center justify-between gap-3 text-[15px]"><span>Allow same-game legs</span><input type="checkbox" className="size-5 accent-lime" checked={sameGame} onChange={(e) => setSameGame(e.target.checked)} /></label>
      {slip.length > 0 && <>
        <div className="flex items-center justify-between gap-2"><StakeInput id={`${idp}-stake`} /><Btn kind="quiet" onClick={() => setSlip([])}>Clear all</Btn></div>
        {started.length > 0 ? <p className="text-miss">Remove {started.length === 1 ? 'the game that has' : 'the games that have'} started to see totals.</p>
          : mathError ? <p className="text-miss">{mathError}</p>
          : math ? <Numbers m={math} stake={stake} /> : <p className="text-fog">Counting same-game results</p>}
        {math?.estimate && <p className="text-sm text-fog">Same-game chance is counted from the saved simulations. Sportsbooks price same-game parlays their own way, so the payout is an estimate.</p>}
        {noPrice.length > 0 && <p className="text-sm text-fog">{BOOK_NAME[book]} has no price saved for {noPrice.map((l) => l.matchup).join(', ')}. The last price is shown.</p>}
        {math && !started.length && <div className="flex flex-wrap gap-2">
          <Btn kind="main" onClick={() => { save(math, stake); setSavedMsg(true); setTimeout(() => setSavedMsg(false), 2000); }}>{savedMsg ? 'Saved to Results' : 'Save parlay'}</Btn>
          <CopyBtn text={parlayText(math, stake, BOOK_NAME[book], asOf)} />
        </div>}
        <p className="text-sm text-fog">{BOOK_NAME[book]} odds as of {stamp(asOf)}. This site doesn&rsquo;t take bets.</p>
      </>}
    </div>
  );
}

export function SlipPanel() {
  const { slip } = useApp();
  return (
    <aside aria-label="Parlay slip" className="sticky top-4 hidden max-h-[calc(100dvh-2rem)] w-[21rem] shrink-0 self-start overflow-y-auto rounded-lg border border-seam bg-field p-4 lg:block">
      <h2 className="head mb-1 text-2xl">Your slip{slip.length > 0 && <span className="text-fog"> {slip.length}</span>}</h2>
      <Body idp="panel" />
    </aside>
  );
}

export function SlipDrawer() {
  const { slip, math, drawer, setDrawer, notice } = useApp();
  return (
    <div className="lg:hidden">
      {drawer && <button type="button" aria-label="Close slip" className="fixed inset-0 z-30 bg-night/70" onClick={() => setDrawer(false)} />}
      <section aria-label="Parlay slip" className="fixed inset-x-0 bottom-0 z-40 rounded-t-xl border-t border-seam bg-field pb-[env(safe-area-inset-bottom)] shadow-[0_-12px_40px_rgb(0_0_0/0.5)]">
        {!drawer && notice && <p role="status" className="px-4 pt-3 text-[15px] text-lamp">{notice}</p>}
        <button type="button" aria-expanded={drawer} onClick={() => setDrawer(!drawer)} className="flex min-h-14 w-full items-center justify-between gap-3 px-4 text-left">
          <span className="head text-xl">Your slip <span className={slip.length ? 'text-lime' : 'text-fog'}>{slip.length}</span></span>
          <span className="text-[15px] text-fog">{math && slip.length > 0 ? <><span className="num text-lg text-chalk">{fmtAmerican(math.american)}</span> hits {pct(math.p, 1)}</> : drawer ? '' : 'Tap odds to add picks'}</span>
          <span aria-hidden className="text-fog">{drawer ? '\u25BC' : '\u25B2'}</span>
        </button>
        {drawer && <div className="max-h-[70dvh] overflow-y-auto px-4 pb-5"><Body idp="drawer" /></div>}
      </section>
    </div>
  );
}
