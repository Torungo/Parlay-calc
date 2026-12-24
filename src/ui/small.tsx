/** The small things around the edge: the site's name and the sentence, my crates, messages, help, the player, and the countries for people who do not use the picture. */
import { useEffect, useLayoutEffect, useRef, useState } from 'react';
import { useShallow } from 'zustand/react/shallow';
import { byId, COUNTRIES } from '@shared/countries';
import { css } from '../core/mood';
import type { Stage } from '../core/stage';
import { dock, events, go, useStore } from '../core/store';
import * as records from '../records';
import { num, sentence, some } from './words';

export function Top({ stage, crates }: { stage: Stage | null; /** Name my crates up here, because the big lines say something else. */ crates: boolean }) {
  const { filters, country, view, panel, mine, all } = useStore(useShallow((s) => ({ filters: s.filters, country: s.country, view: s.view, panel: s.panel, mine: s.mine, all: s.crates }))), words = sentence(filters, country), open = ['genre', 'decade', 'search'] as const;
  return (
    <header className="top">
      <button className="name" onClick={go.home} aria-label="World Crate, back to the planet">World Crate</button>
      {view !== 'planet' && country && <p className="sentence">{open.map((p, i) => <button key={p} onClick={() => go.panel(p)} aria-expanded={panel === p} aria-haspopup="listbox">{words[i]}</button>)}</p>}
      {mine && crates && <p className="sentence mines">{all.map((c) => <button key={c.id} onClick={() => go.openMine(c.id)} aria-pressed={c.id === mine}><i style={{ background: c.color }} />{c.name}</button>)}</p>}
      <button className="ask" onClick={() => go.panel('help')} aria-expanded={panel === 'help'} aria-label="Keys and help">?</button>
      <button className="mine" onClick={() => (view === 'mine' ? go.home() : go.openMine())}>Your crates <Shelf stage={stage} /></button>
    </header>
  );
}

/** The backs of the records I saved last, as they stand in a crate, in the colors of their covers. This is where saved sleeves land. */
function Shelf({ stage }: { stage: Stage | null }) {
  const { all, crates } = useStore(useShallow((s) => ({ all: s.kept, crates: s.crates }))), [air, setAir] = useState<number[]>([]), box = useRef<HTMLSpanElement>(null);
  useLayoutEffect(() => { dock.el = box.current; return () => { dock.el = null; }; }, []);
  useEffect(() => {
    const land = (id: number): void => {
      setAir((a) => a.filter((x) => x !== id)); if (stage?.calm ?? true) return;
      box.current?.animate([{ transform: 'none' }, { transform: 'translateY(7px) rotate(1.4deg) scaleY(0.93)', offset: 0.16, easing: 'cubic-bezier(0.3, 0, 0.4, 1)' }, { transform: 'translateY(-2.5px) rotate(-0.7deg)', offset: 0.46, easing: 'ease-in-out' }, { transform: 'translateY(1px)', offset: 0.72 }, { transform: 'none' }], { duration: 620, easing: 'cubic-bezier(0.1, 0.8, 0.4, 1)' });
    };
    const offKeep = events.on('keep', ({ rec }) => { if (!stage) return; setAir((a) => [...a, rec.id]); setTimeout(() => setAir((a) => a.filter((x) => x !== rec.id)), 1600); }), offDocked = events.on('docked', ({ rec }) => land(rec.id));
    return () => { offKeep(); offDocked(); };
  }, [stage]);
  const here = all.filter((k) => !air.includes(k.rec.id)), last = here.slice(0, 11).reverse();
  return (
    <><b className="n">{num(here.length)}</b>
      <span className="shelf" ref={box} aria-hidden="true">{last.map((k, i) => <i key={k.id} style={{ background: k.rec.tones ? css(k.rec.tones[0]) : crates.find((c) => c.id === k.crateId)?.color, height: `${82 + ((k.rec.id * 7) % 19)}%`, transform: `rotate(${(((k.rec.id * 13) % 7) - 3) * 0.7}deg)`, right: (last.length - 1 - i) * 5 + 4 }} />)}</span></>
  );
}

/** One short sentence at a time, with a way back where there is one. */
export function Toast() {
  const toast = useStore((s) => s.toast), [gone, setGone] = useState(0), [held, setHeld] = useState(false), up = toast && toast.id !== gone ? toast : null;
  useEffect(() => { if (!up || held) return; const t = setTimeout(() => setGone(up.id), 5000); return () => clearTimeout(t); }, [up?.id, held]); // eslint-disable-line
  return <div className="toasts" role="status" aria-live="polite">{up && <p key={up.id} className={up.quiet ? 'sr' : 'toast'} onPointerEnter={() => setHeld(true)} onPointerLeave={() => setHeld(false)}>{up.text}{up.undo && <button onClick={() => { up.undo!(); setGone(up.id); }}>Undo</button>}</p>}</div>;
}

const KEYS: [string, string][] = [['Arrows', 'Flip through the crate'], ['Enter', 'Pull the record out'], ['Esc', 'One step back'], ['S', 'Save, or take out again'], ['T', 'Turn it over'], ['Space', 'Play or stop'], ['W', 'Lay them all out'], ['D', 'The next records'], ['A', 'Take me anywhere'], ['/', 'Find a country'], ['C', 'Your crates'], ['?', 'This list']];
export function Help() {
  const from = records.source(), box = useRef<HTMLDivElement>(null);
  useEffect(() => { box.current?.focus({ preventScroll: true }); }, []);
  return (
    <div className="help" role="dialog" aria-label="Keys and help" tabIndex={-1} ref={box}>
      <dl>{KEYS.map(([k, what]) => <div key={k}><dt>{k}</dt><dd>{what}</dd></div>)}</dl>
      <p>What you save stays in this browser. Save a backup now and then, in your crates.</p>
      <p>The records come from {from ? from.source : 'Discogs data'}, a file Discogs puts in the public domain (CC0). This site is not part of Discogs. Covers are pictures of YouTube videos. Country shapes: Natural Earth.</p>
      <button className="quiet" onClick={() => go.panel(null)}>Close</button>
    </div>
  );
}

/** YouTube's own small player. It is only there while something plays, and nothing lies on top of it. */
export function Player() {
  const rec = useStore((s) => s.playing), src = rec && records.links.player(rec);
  if (!rec || !src) return null;
  return (
    <section className="player" aria-label="Player">
      <iframe key={rec.id} src={src} title={`${rec.artist}, ${rec.title}, on YouTube`} allow="autoplay; encrypted-media; picture-in-picture" referrerPolicy="strict-origin-when-cross-origin" allowFullScreen />
      <p><b>{rec.title}</b><a href={records.links.video(rec)!} target="_blank" rel="noopener noreferrer">Open on YouTube</a><button onClick={() => go.play(null)}>Close</button></p>
    </section>
  );
}

/** All countries as buttons, for screen readers and keyboards. The tab key stops here once; arrows go to the nearest country in that direction, and the big line says which one it is. */
export function Countries() {
  const filters = useStore((s) => s.filters), ready = useStore((s) => s.ready), hover = useStore((s) => s.hover), first = hover ?? 'PA', list = useRef<HTMLUListElement>(null);
  const near = (from: string, dx: number, dy: number): string | null => {
    let best: string | null = null, least = Infinity; const a = byId[from];
    for (const c of COUNTRIES) {
      if (c.id === from) continue; const x = ((((c.lon - a.lon) % 360) + 540) % 360 - 180) * Math.cos(a.lat * Math.PI / 180), y = c.lat - a.lat, along = x * dx + y * dy, across = Math.abs(x * dy) + Math.abs(y * dx);
      if (along > 0.5 && across < along * 1.6) { const d = along + across * 1.4; if (d < least) { least = d; best = c.id; } }
    }
    return best;
  };
  return (
    <nav className="sr lands" aria-label="Countries"><ul ref={list} onBlur={(e) => { if (!e.currentTarget.contains(e.relatedTarget)) go.hover(null); }} onKeyDown={(e) => {
      const d = { ArrowLeft: [-1, 0], ArrowRight: [1, 0], ArrowUp: [0, 1], ArrowDown: [0, -1] }[e.key]; if (!d) return; e.preventDefault(); e.stopPropagation();
      const to = near((e.target as HTMLElement).dataset.id!, d[0], d[1]); if (to) list.current?.querySelector<HTMLElement>(`[data-id="${to}"]`)?.focus();
    }}>{ready && COUNTRIES.map((c) => <li key={c.id}><button data-id={c.id} tabIndex={c.id === first ? 0 : -1} onFocus={() => go.hover(c.id)} onClick={() => go.visit(c.id)}>{c.name}, {some(records.count(c.id, filters), 'record')}</button></li>)}</ul></nav>
  );
}
