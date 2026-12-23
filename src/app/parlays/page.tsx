'use client';
import { useEffect, useMemo, useState } from 'react';
import { useApp } from '@/components/Provider';
import { Btn, Empty, Tabs } from '@/components/bits';
import { CopyBtn, LegRow, Numbers, parlayText, StakeInput } from '@/components/Slip';
import { buildParlays, eligible, legsOf, swapLeg, labelOptions, type BuildInput, type BuildResult, type Label, type Leg, type Option } from '@/lib/parlay';
import type { Market } from '@/lib/engine/joint';
import { fmtAmerican } from '@/lib/odds';
import { isoDay, pct, stamp } from '@/lib/client/format';
import { BOOK_NAME, type BookId, type League } from '@/lib/types';

const TARGETS = [2, 3, 5, 10, 25, 50, 100];
const NOTE: Record<Label, string> = {
  Safest: 'Among the most likely to hit',
  'Best value': 'Among the best expected results per $100',
  Balanced: 'In the middle on chance, value and payout',
  'Long shot': 'Among the biggest payouts, and the least likely',
};
const sel = 'min-h-11 w-full rounded-md border border-seam bg-night px-3 text-chalk';

export default function Parlays() {
  const app = useApp();
  const { index, games, book, setBook, slip, setSlip, stake, sameGame, setSameGame, save, now, needJoints } = app;
  const [legs, setLegs] = useState(3);
  const [target, setTarget] = useState(5);
  const [custom, setCustom] = useState('');
  const [league, setLeague] = useState<'both' | League>('both');
  const [markets, setMarkets] = useState<Market[]>(['ml', 'spread', 'total']);
  const [from, setFrom] = useState('');
  const [to, setTo] = useState('');
  const [minHit, setMinHit] = useState(0);
  const [locked, setLocked] = useState<string[]>([]);
  const [exclude, setExclude] = useState<string[]>([]);
  const [res, setRes] = useState<BuildResult | null>(null);
  const [busy, setBusy] = useState(false);
  const [err, setErr] = useState<string | null>(null);
  const [used, setUsed] = useState<BuildInput | null>(null);
  const [savedIds, setSavedIds] = useState<string[]>([]);

  const pool = useMemo(() => games.filter((g) => g.status === 'pre').flatMap((g) => legsOf(g, book)), [games, book]);
  const openGames = useMemo(() => games.filter((g) => g.status === 'pre' && Date.parse(g.start) > now && g.odds[book]), [games, book, now]);
  const T = target === 0 ? Number(custom) : target;
  const input = (seed: number): BuildInput => ({
    pool, legs, target: T, minHit: minHit / 100, markets, leagues: league === 'both' ? ['nfl', 'nba'] : [league],
    from: from ? new Date(`${from}T00:00`).getTime() : undefined, to: to ? new Date(`${to}T23:59:59`).getTime() : undefined,
    now: Date.now(), exclude, locked: pool.filter((l) => locked.includes(l.key)), sameGame, seed,
  });
  const count = useMemo(() => new Set(eligible(input(1)).map((l) => l.gameId)).size, [pool, markets, league, from, to, minHit, exclude, locked, sameGame, now]); // eslint-disable-line react-hooks/exhaustive-deps

  // Old results would show stale prices once the inputs change.
  useEffect(() => { setRes(null); }, [book]);

  const build = async (over: Partial<BuildInput> = {}) => {
    setErr(null);
    if (!(T >= 1.1 && T <= 10000)) { setErr('Enter a custom payout between 1.1x and 10,000x.'); return; }
    if (!markets.length) { setErr('Pick at least one bet type.'); return; }
    if (from && to && from > to) { setErr('The start date is after the end date.'); return; }
    setBusy(true);
    await new Promise((r) => setTimeout(r, 30));
    try {
      const b = { ...input((Date.now() ^ (Math.random() * 1e9)) >>> 0), ...over };
      if (sameGame) b.joints = await needJoints([...new Set([...eligible(b), ...b.locked].map((l) => l.gameId))]);
      setUsed(b); setRes(buildParlays(b)); setSavedIds([]);
    } catch (e) { setErr(`Could not build parlays: ${(e as Error).message}`); }
    setBusy(false);
  };
  const swap = (o: Option, i: number) => {
    if (!used || !res?.ok) return;
    const m = swapLeg(o.legs, i, { ...used, now: Date.now() }, new Set(o.legs.map((l) => l.key)));
    if (!m) { setErr('No other pick fits these filters.'); return; }
    setErr(Math.abs(Math.log(m.dec / used.target)) > Math.log(1.15) ? `The closest swap pays ${m.dec.toFixed(2)}x, outside 15% of your target.` : null);
    setRes({ ...res, options: labelOptions(res.options.map((x) => (x.id === o.id ? m : x))) });
  };
  const teams = useMemo(() => {
    const m = new Map<string, string>();
    for (const g of openGames) for (const t of [g.home, g.away]) m.set(`${g.league}:${t.abbr}`, `${t.name} (${g.league.toUpperCase()})`);
    return [...m].sort((a, b) => a[1].localeCompare(b[1]));
  }, [openGames]);
  const asOf = openGames.map((g) => g.odds[book]!.asOf).sort()[0] ?? null;
  const flip = (m: Market) => setMarkets(markets.includes(m) ? markets.filter((x) => x !== m) : [...markets, m]);

  return (
    <>
      <h1 className="head text-[2.1rem] leading-tight sm:text-5xl">Build a parlay</h1>
      <p className="mt-1 max-w-prose text-[17px] text-fog">Choose a leg count and a payout. You get several different ways to reach it, with the real chance each one hits.</p>
      <form className="mt-5 grid gap-x-5 gap-y-4 rounded-lg border border-seam bg-field p-4 sm:grid-cols-2 xl:grid-cols-3" onSubmit={(e) => { e.preventDefault(); void build(); }}>
        <label className="text-sm text-fog">Number of legs: <span className="text-base font-bold text-chalk">{legs}</span>
          <input type="range" min={2} max={12} value={legs} onChange={(e) => setLegs(+e.target.value)} className="mt-2 block h-8 w-full accent-lime" /></label>
        <div><span className="text-sm text-fog" id="tp">Target payout</span>
          <div className="mt-1 flex gap-2"><select aria-labelledby="tp" className={sel} value={target} onChange={(e) => setTarget(+e.target.value)}>{TARGETS.map((t) => <option key={t} value={t}>{t}x</option>)}<option value={0}>Custom</option></select>
            {target === 0 && <input aria-label="Custom payout multiple" inputMode="decimal" placeholder="e.g. 7.5" className={sel} value={custom} onChange={(e) => setCustom(e.target.value)} />}</div></div>
        <div className="self-end"><StakeInput id="b-stake" /></div>
        <div><span className="mb-1 block text-sm text-fog">League</span><Tabs label="League" value={league} onChange={setLeague} options={[{ v: 'both', l: 'Both' }, { v: 'nfl', l: 'NFL' }, { v: 'nba', l: 'NBA' }]} /></div>
        <div><span className="mb-1 block text-sm text-fog">Bet types</span><div className="flex gap-1.5">{([['ml', 'Winner'], ['spread', 'Spread'], ['total', 'Total']] as [Market, string][]).map(([m, l]) => <button type="button" key={m} aria-pressed={markets.includes(m)} onClick={() => flip(m)} className={`min-h-11 rounded-md border px-3 text-[15px] ${markets.includes(m) ? 'border-chalk bg-chalk font-bold text-night' : 'border-seam text-fog'}`}>{l}</button>)}</div></div>
        <div><span className="mb-1 block text-sm text-fog">Sportsbook</span><Tabs<BookId> label="Sportsbook" value={book} onChange={setBook} options={[{ v: 'draftkings', l: 'DraftKings' }, { v: 'fanduel', l: 'FanDuel' }]} /></div>
        <label className="text-sm text-fog">Minimum hit % per leg: <span className="text-base font-bold text-chalk">{minHit ? `${minHit}%` : 'any'}</span>
          <input type="range" min={0} max={80} step={5} value={minHit} onChange={(e) => setMinHit(+e.target.value)} className="mt-2 block h-8 w-full accent-lime" /></label>
        <div className="grid grid-cols-2 gap-2"><label className="text-sm text-fog">From<input type="date" min={isoDay(new Date(now))} value={from} onChange={(e) => setFrom(e.target.value)} className={`${sel} mt-1`} /></label><label className="text-sm text-fog">To<input type="date" min={from || isoDay(new Date(now))} value={to} onChange={(e) => setTo(e.target.value)} className={`${sel} mt-1`} /></label></div>
        <label className="flex min-h-11 items-center gap-3 self-end text-[15px]"><input type="checkbox" className="size-5 accent-lime" checked={sameGame} onChange={(e) => setSameGame(e.target.checked)} />Allow same-game legs</label>
        <label className="text-sm text-fog">Always include a pick<select className={`${sel} mt-1`} value="" onChange={(e) => e.target.value && setLocked([...locked, e.target.value])}><option value="">Choose a pick</option>{openGames.map((g) => <optgroup key={g.id} label={`${g.away.abbr} @ ${g.home.abbr}`}>{legsOf(g, book).filter((l) => !locked.includes(l.key)).map((l) => <option key={l.key} value={l.key}>{l.label} {fmtAmerican(l.american)}</option>)}</optgroup>)}</select></label>
        <label className="text-sm text-fog">Leave a team out<select className={`${sel} mt-1`} value="" onChange={(e) => e.target.value && setExclude([...exclude, e.target.value])}><option value="">Choose a team</option>{teams.filter(([k]) => !exclude.includes(k)).map(([k, l]) => <option key={k} value={k}>{l}</option>)}</select></label>
        {(locked.length > 0 || exclude.length > 0) && <div className="flex flex-wrap gap-2 sm:col-span-2 xl:col-span-3">
          {locked.map((k) => { const l = pool.find((x) => x.key === k); return <button type="button" key={k} onClick={() => setLocked(locked.filter((x) => x !== k))} className="min-h-9 rounded border border-lime px-2.5 text-sm">Included: {l ? `${l.label} (${l.matchup})` : 'no longer offered'} <span aria-label="remove">{'\u2715'}</span></button>; })}
          {exclude.map((k) => <button type="button" key={k} onClick={() => setExclude(exclude.filter((x) => x !== k))} className="min-h-9 rounded border border-seam px-2.5 text-sm">Left out: {teams.find(([x]) => x === k)?.[1] ?? k} <span aria-label="remove">{'\u2715'}</span></button>)}
        </div>}
        <div className="flex flex-wrap items-center gap-3 sm:col-span-2 xl:col-span-3">
          <Btn kind="main" className="min-h-12 px-6 text-[17px]" disabled={busy || !index} onClick={() => void build()}>{busy ? 'Building' : 'Build parlays'}</Btn>
          <span className="text-[15px] text-fog">{index ? `${count} ${count === 1 ? 'game fits' : 'games fit'} these filters. ${BOOK_NAME[book]} odds as of ${stamp(asOf)}.` : 'Loading games'}</span>
        </div>
      </form>
      {err && <p role="alert" className="mt-4 text-miss">{err}</p>}
      {busy && <div className="mt-6 grid gap-4 xl:grid-cols-2" aria-busy="true">{[0, 1].map((i) => <div key={i} className="skeleton h-72 rounded-lg" />)}</div>}
      {!busy && res && (res.ok ? (
        <section className="mt-7" aria-live="polite">
          <div className="mb-3 flex flex-wrap items-center justify-between gap-3"><h2 className="head text-3xl">{res.options.length} {res.options.length === 1 ? 'option' : 'options'}</h2><Btn onClick={() => void build()}>Regenerate</Btn></div>
          {res.note && <p className="mb-3 text-[15px] text-lamp">{res.note}</p>}
          <div className="grid gap-4 xl:grid-cols-2">{res.options.map((o) => (
            <article key={o.id} className="flex flex-col rounded-lg border border-seam bg-field p-4">
              <h3 className="head text-2xl">{o.label}</h3><p className="text-sm text-fog">{NOTE[o.label]}</p>
              <div className="my-2 divide-y divide-seam">{o.legs.map((l, i) => <LegRow key={l.key} l={l} right={used?.locked.some((x) => x.key === l.key) ? <span className="w-14 text-center text-sm text-fog">Included</span> : <button type="button" aria-label={`Swap ${l.label}`} onClick={() => swap(o, i)} className="min-h-10 w-14 rounded text-sm text-fog underline decoration-seam underline-offset-4 hover:text-chalk">Swap</button>} />)}</div>
              <div className="mt-auto border-t border-seam pt-3"><Numbers m={o} stake={stake} /></div>
              <div className="mt-3 flex flex-wrap gap-2">
                <Btn onClick={() => { save(o, stake); setSavedIds([...savedIds, o.id]); }} disabled={savedIds.includes(o.id)}>{savedIds.includes(o.id) ? 'Saved' : 'Save'}</Btn>
                <CopyBtn text={parlayText(o, stake, BOOK_NAME[book], asOf)} />
                <Btn onClick={() => setSlip(o.legs as Leg[])}>{slip.length ? 'Replace slip' : 'Send to slip'}</Btn>
              </div>
            </article>
          ))}</div>
        </section>
      ) : (
        <div className="mt-6"><Empty title={res.reason}>
          {res.closest ? <>
            <p>The closest {legs}-leg parlay pays {res.closest.dec.toFixed(2)}x and hits {pct(res.closest.p, 1)} of the time.</p>
            <div className="mt-3 flex flex-wrap gap-2"><Btn onClick={() => { setTarget(0); setCustom(res.closest!.dec.toFixed(2)); void build({ target: res.closest!.dec }); }}>Build around {res.closest.dec.toFixed(2)}x</Btn></div>
          </> : res.maxLegs >= 2 ? <>
            <p>The most you can have is {res.maxLegs} legs{sameGame ? '' : ', at one per game'}.</p>
            {res.maxLegs < legs && <Btn className="mt-3" onClick={() => { setLegs(Math.max(2, res.maxLegs)); void build({ legs: Math.max(2, res.maxLegs) }); }}>Use {res.maxLegs} legs</Btn>}
          </> : <p>Try a wider date range, both leagues or a lower minimum hit %.</p>}
        </Empty></div>
      ))}
    </>
  );
}
