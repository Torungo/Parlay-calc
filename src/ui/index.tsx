/** The page on top of the picture: one voice of three big lines, and everything small around it. */
import '../core/tokens.css';
import './ui.css';
import { useEffect, useMemo, useRef, useState, type CSSProperties, type ReactNode } from 'react';
import { COUNTRIES } from '@shared/countries';
import type { Filters } from '@shared/types';
import { useShallow } from 'zustand/react/shallow';
import { loadDisplay } from '../core/fit';
import { LANDED } from '../core/rig';
import type { Stage } from '../core/stage';
import { go, useStore } from '../core/store';
import * as records from '../records';
import { Flat } from './flat';
import { useFocusKept, useKeys } from './keys';
import { CrateTools, Notes, useKeptFront, useMyCrate, Who } from './mine';
import { CrateLine, Facts, LookUp, More, Save, Songs, useFront } from './record';
import { reset } from './set';
import { Sheet } from './sheet';
import { useSize, type Size } from './size';
import { Countries, Help, Player, Toast, Top } from './small';
import { Place, prepare, Reel, Voice, type From, type Say } from './voice';
import { inPlace, nothing, num, sentence, some, voiceOf } from './words';

/** The country whose crate I have reached. While I am still falling, the voice says where I am going. */
function useArrived(stage: Stage | null, flat: boolean): string | null {
  const [at, setAt] = useState<string | null>(null), country = useStore((s) => s.country);
  useEffect(() => {
    if (!stage) return;
    let going: string | null = null, was = Infinity, told = false;
    stage.add({ draw() {}, update() {
      const to = useStore.getState().country, d = stage.rig.now.dist;
      if (to !== going) { going = to; told = false; was = Infinity; }
      if (to && !told && (!stage.rig.flying || (d < was && d < LANDED.dist * 1.5))) { told = true; setAt(to); }
      was = d; return false;
    } });
  }, [stage]);
  return flat ? country : at === country ? at : null;
}
/** True only when something takes longer than a moment, so that what is quick never flickers. */
function useSlow(busy: boolean, ms = 260): boolean {
  const [slow, set] = useState(false);
  useEffect(() => { if (!busy) { set(false); return; } const t = setTimeout(() => set(true), ms); return () => clearTimeout(t); }, [busy, ms]);
  return busy && slow;
}

export function Ui({ stage, flat }: { stage: Stage | null; flat: boolean }) {
  const [font, setFont] = useState(false), size = useSize(); useKeys();
  useEffect(() => { void loadDisplay().then(() => { reset(); setFont(true); }); }, []);
  const s = useStore(useShallow((s) => ({ view: s.view, panel: s.panel, wall: s.wall, playing: !!s.playing })));
  const vars = { '--w': `${size.W}px`, '--v': `${size.H}px`, '--base': `${size.base}px` } as CSSProperties;
  return (
    <div className="ui" data-wide={size.wide || undefined} data-tall={!size.wide || undefined} data-view={s.view} data-panel={s.panel ?? undefined} data-wall={s.wall || undefined} data-playing={s.playing || undefined} data-flat={flat || undefined} style={vars}>
      <div className="shade" aria-hidden="true" />
      {flat && font && <Flat />}
      <Top stage={stage} crates={!size.wide || s.view === 'record'} />
      {font && <main><Words size={size} stage={stage} flat={flat} /></main>}
      {s.view === 'planet' && !flat && <Countries />}
      <Player />
      {s.panel === 'help' && <Help />}
      <Toast />
      <Spoken />
    </div>
  );
}

/** The title a little louder than the artist, the place much quieter. */
const LOUD = [1, 1.15, 0.7];

function Words({ size, stage, flat }: { size: Size; stage: Stage | null; flat: boolean }) {
  const s = useStore(useShallow((s) => ({ view: s.view, ready: s.ready, problem: s.problem, filters: s.filters, hover: s.hover, country: s.country, roulette: s.roulette, dealt: s.dealt, n: s.deck.length, deckId: s.deckId, front: s.front, panel: s.panel, wall: s.wall, crates: s.crates, mine: s.mine })));
  const rec = useFront(), arrived = useArrived(stage, flat), slow = useSlow(!s.dealt), from: From = useRef(null), calm = stage?.calm ?? true, [name, setName] = useState<string | null>(null), crate = useMyCrate(), kept = useKeptFront();
  const last = useRef({ front: 0, deck: 0 }), dir: 1 | -1 = last.current.deck === s.deckId && s.front < last.current.front ? -1 : 1; useEffect(() => { last.current = { front: s.front, deck: s.deckId }; });
  const picking = s.panel === 'genre' || s.panel === 'decade' ? s.panel : null, seeking = s.panel === 'search', orbit = s.view === 'planet', there = !!s.country && arrived === s.country && !slow;
  const empty = there && s.dealt && !s.n;

  // Without 3D there is no planet to spin: the surprise is there at once.
  useEffect(() => { if (flat && s.roulette) go.visit(s.roulette); }, [flat, s.roulette]);
  // While the planet spins, the third line runs through places where there is something to find.
  const spin = useMemo(() => { if (!s.roulette) return undefined; const l = records.levels(s.filters), some = COUNTRIES.filter((c, i) => l[i] && c.id !== s.roulette); return Array.from({ length: 21 }, () => inPlace(some[Math.floor(Math.random() * some.length)]?.id ?? s.roulette!)); }, [s.roulette]); // eslint-disable-line
  const say = useMemo((): Say => {
    if (s.view === 'mine' && (size.wide || !rec)) { const names = s.crates.map((c) => (c.id === s.mine && name?.trim() ? name.trim() : c.name)), n = names.length; return { lines: names, most: 1, tall: n <= 3 ? undefined : Math.round(n * size.W * 0.115), at: s.crates.findIndex((c) => c.id === s.mine), dim: (i) => s.crates[i].id !== s.mine, on: s.crates.map((c) => ({ label: `Open ${c.name}`, press: () => go.openMine(c.id), color: c.color })) }; }
    if (rec && (s.mine || there) && !orbit) return { lines: voiceOf(rec), loud: LOUD };
    if (empty && !s.problem) return { lines: nothing(s.filters, s.country!), most: 1 };
    const place = orbit ? s.roulette ?? s.hover : s.country;
    return { lines: sentence(s.filters, place), most: 1, spin, on: (['genre', 'decade', 'search'] as const).map((p, i) => ({ label: `${['Music', 'Years', 'Place'][i]}: ${sentence(s.filters, place)[i]}`, press: () => go.panel(p), turns: true, open: s.panel === p })) };
  }, [s, rec, there, empty, orbit, name, size, spin]);

  // The next names are set while nothing else is going on, so that a flip only has to show them.
  useEffect(() => {
    if (!s.n || typeof requestIdleCallback !== 'function') return;
    const id = requestIdleCallback((free) => { const { deck, front } = useStore.getState(); for (const k of [1, 2, 3, -1, 4, 5]) if (deck[front + k] && free.timeRemaining() > 4) prepare(voiceOf(deck[front + k]), size, LOUD); }, { timeout: 1000 }); return () => cancelIdleCallback(id);
  }, [s.front, s.deckId, s.n, size]);

  const nth = ['genre', 'decade', 'search'].indexOf(s.panel ?? '');
  useFocusKept(`${s.view} ${s.country} ${there} ${s.mine} ${s.wall}`, nth < 0 ? null : orbit ? `[data-line='${nth}']` : `.sentence button:nth-child(${nth + 1})`);

  if (s.wall && !flat) return <CrateLine />;
  if (picking) return <Reel key={picking} kind={picking} size={size} from={from} calm={calm} />;
  if (seeking) return <Place size={size} calm={calm} />;

  // What stands below the voice: a line about it, the main button, where to look it up, and the rest.
  const here = !!rec && (there || !!s.mine), k = s.mine ? kept : undefined;
  const parts: { facts: ReactNode; main: ReactNode; look?: ReactNode; rest?: ReactNode; line?: boolean } | null = s.problem ? problem(s.problem, !orbit)
    : orbit ? { facts: <Found place={s.hover} ready={s.ready && !s.roulette} filters={s.filters} />, main: <Main press={go.anywhere}><b>Take me anywhere</b></Main> }
      : s.view === 'mine' && !k ? { facts: <p className="facts"><span>Nothing in here yet. Find a record and press Save.</span></p>, main: <Main press={go.anywhere}><b>Take me anywhere</b></Main>, rest: crate && <CrateTools crate={crate} rename={setName} /> }
        : empty ? ways(s.filters, s.country!)
          : here ? { facts: k && s.view === 'mine' && size.wide ? <Who rec={rec} /> : <Facts rec={rec} />, main: <Save rec={rec} />, look: <LookUp rec={rec} />, line: true, rest: s.view === 'record' ? <div className="pulled">{k && <Notes key={k.id} k={k} />}<Songs rec={rec} /><More rec={rec} /></div> : s.view === 'mine' && k && <><Notes key={k.id} k={k} />{crate && <CrateTools crate={crate} rename={setName} />}</> }
            : null;
  const voice = <Voice say={say} size={size} dir={dir} from={from} calm={calm} />;
  if (size.wide) return <>{voice}{parts && <div className="below">{parts.facts}<div className="row">{parts.main}{parts.look}</div>{parts.rest}</div>}{parts?.line && <CrateLine flat={flat} />}</>;
  const sheet = parts && (parts.look || parts.rest);
  return <>{voice}{parts && !sheet && <div className="under">{parts.facts}</div>}{sheet && <Sheet id={`${s.view}${s.deckId}`}>{parts.look}{parts.facts}{parts.line && <CrateLine flat={flat} />}{parts.rest}</Sheet>}{parts && <div className="foot">{parts.main}</div>}</>;
}
const Main = ({ press, children }: { press: () => void; children: ReactNode }) => <button className="main" onClick={press}>{children}</button>;

/** In orbit: how much there is to find. Empty while the planet spins, because the names that run through are not where it will stop. */
function Found({ place, ready, filters }: { place: string | null; ready: boolean; filters: Filters }) {
  const n = ready ? (place ? records.count(place, filters) : records.total(filters)) : 0, lands = useMemo(() => (ready ? records.levels(filters).reduce((k, x) => k + (x ? 1 : 0), 0) : 0), [ready, filters]);
  return <p className="facts"><span>{!ready ? '\u00a0' : place ? some(n, 'record') : n ? `${some(n, 'record')} from ${some(lands, 'country', 'countries')}` : 'Nothing matches anywhere. Try any year or any music.'}</span></p>;
}
function problem(text: string, there: boolean): { facts: ReactNode; main: ReactNode } {
  return { facts: <p className="facts"><span>{navigator.onLine ? text : 'You are offline, so no records can load. Your own crates still work.'}</span></p>, main: <Main press={() => { if (there) go.deal(); else void go.start(); }}><b>Try again</b></Main> };
}
/** Nothing matches here: what is closest. */
function ways(filters: Filters, country: string): { facts: ReactNode; main: ReactNode; rest?: ReactNode } {
  const [first, ...others] = records.ways(country, filters), take = (w: records.Way) => () => { if (w.country === country) go.filter(w.filters); else go.visit(w.country); };
  if (!first) return { facts: <p className="facts"><span>This collection has no records from here.</span></p>, main: <Main press={go.anywhere}><b>Take me anywhere</b></Main> };
  return { facts: <p className="facts"><span>The closest there is:</span></p>, main: <Main press={take(first)}><b>{first.label}</b> <span>{some(first.count, 'record')}</span></Main>, rest: others.length > 0 && <div className="ways">{others.map((w) => <button key={w.id} onClick={take(w)}>{w.label}<span>{num(w.count)}</span></button>)}</div> };
}

/** Tells screen readers which record is at the front, once I stop flipping. */
function Spoken() {
  const { rec, front, n, on } = useStore(useShallow((s) => ({ rec: s.deck[s.front], front: s.front, n: s.deck.length, on: s.view !== 'planet' }))), [text, setText] = useState('');
  useEffect(() => { if (!rec || !on) { setText(''); return; } const t = setTimeout(() => setText(`${voiceOf(rec).join(', ')}. ${num(front + 1)} of ${num(n)}.${go.isKept(rec) ? ' Saved.' : ''}`), 700); return () => clearTimeout(t); }, [rec, front, n, on]);
  return <p className="sr" aria-live="polite">{text}</p>;
}
