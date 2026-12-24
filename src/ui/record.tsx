/** Everything about the record at the front, below its name: what it is, saving it, looking it up, its songs, and what else is there. */
import { useEffect, useRef, useState } from 'react';
import { useShallow } from 'zustand/react/shallow';
import type { Rec, Track } from '@shared/types';
import { go, useStore } from '../core/store';
import * as kept from '../kept';
import * as records from '../records';
import { inMenu, useMenu } from './keys';
import { columnsOf, genresOf, num, pressing } from './words';

export const useFront = (): Rec | undefined => useStore((s) => s.deck[s.front]);

export function Facts({ rec }: { rec: Rec }) {
  const a = pressing(rec), b = genresOf(rec); return <p className="facts"><span title={a}>{a}</span><span title={b}>{b}</span></p>;
}

/** Saves, or takes out again. S does the same. */
export const saveOrNot = (): void => { const s = useStore.getState(), k = go.isKept(s.deck[s.front]); void go.keep(k ? k.crateId : null); };

export function Save({ rec }: { rec: Rec }) {
  const { crates, all, target, mine } = useStore(useShallow((s) => ({ crates: s.crates, all: s.kept, target: s.target, mine: s.mine }))), [open, setOpen] = useState(false), box = useRef<HTMLDivElement>(null);
  const has = new Set(all.filter((k) => k.rec.id === rec.id).map((k) => k.crateId)), there = mine ? (has.has(mine) ? mine : null) : crates.find((c) => has.has(c.id))?.id ?? null, crate = crates.find((c) => c.id === (there ?? target)) ?? crates[0];
  useMenu(open, box, () => setOpen(false)); useEffect(() => { setOpen(false); }, [rec.id]);
  if (!crate) return <div className="save" />;
  const into = (id: string): void => { setOpen(false); void go.keep(id); };
  return (
    <div className="save" ref={box} data-saved={!!there || undefined} onKeyDown={open ? inMenu : undefined}>
      <button className="main" onClick={saveOrNot} aria-pressed={!!there}>{there && <Tick />}<b>{there ? 'Saved' : 'Save'}</b> <span>in {crate.name}</span></button>
      <button className="which" onClick={() => setOpen(!open)} aria-expanded={open} aria-label="Choose another crate"><svg viewBox="0 0 12 12" aria-hidden="true"><path d="M2 4l4 4 4-4" /></svg></button>
      {open && <ul className="menu">
        {crates.map((c) => <li key={c.id}><button onClick={() => into(c.id)} aria-pressed={has.has(c.id)}><i style={{ background: c.color }} /><span>{c.name}</span>{has.has(c.id) && <Tick />}</button></li>)}
        <li><NewCrate done={(id) => into(id)} /></li>
      </ul>}
    </div>
  );
}
const Tick = () => <svg className="tick" viewBox="0 0 16 16" aria-hidden="true"><path d="M2.5 8.5l3.7 3.8 7.3-8.6" /></svg>;
/** A name and Enter, that is all it takes. */
export function NewCrate({ done }: { done: (id: string) => void }) {
  const [name, setName] = useState('');
  return (
    <form className="new" onSubmit={(e) => { e.preventDefault(); if (name.trim()) void go.mine(kept.newCrate(name)).then((ok) => { const id = useStore.getState().target; if (ok && id) done(id); }); }}>
      <input value={name} onChange={(e) => setName(e.target.value)} placeholder="New crate" aria-label="Name of a new crate" maxLength={80} />{name.trim() && <button type="submit">Make it</button>}
    </form>
  );
}

const out = { target: '_blank', rel: 'noopener noreferrer' } as const;
export const LookUp = ({ rec }: { rec: Rec }) => (
  <nav className="look" aria-label="Look it up"><a href={records.links.youtube(rec)} {...out}>YouTube</a><a href={records.links.spotify(rec)} {...out}>Spotify</a><a href={records.links.discogs(rec)} {...out}>Discogs</a></nav>
);

/** The songs, one side on the left and one on the right, as on the back of a sleeve. */
export function Songs({ rec }: { rec: Rec }) {
  const [list, setList] = useState<{ id: number; tracks: Track[] | null } | null>(null);
  useEffect(() => { let on = true; records.tracksOf(rec).then((tracks) => { if (on) setList({ id: rec.id, tracks }); }, () => { if (on) setList({ id: rec.id, tracks: null }); }); return () => { on = false; }; }, [rec]);
  if (!list?.tracks) return list?.id === rec.id ? <p className="quiet">Discogs lists no songs for this one.</p> : null;
  return <div className="songs">{columnsOf(list.tracks).map((col, i) => col.length > 0 && <ol key={i}>{col.map((t, k) => (
    <li key={k} tabIndex={-1}><i>{t.position}</i><b>{t.title}</b>{t.duration && <time>{t.duration}</time>}<span><a href={records.links.youtube(rec, t.title)} {...out} aria-label={`${t.title} on YouTube`}>YouTube</a><a href={records.links.spotify(rec, t.title)} {...out} aria-label={`${t.title} on Spotify`}>Spotify</a></span></li>
  ))}</ol>)}</div>;
}
/** Others from here by the same people. They go right behind this one, and I am at the first of them. */
export function More({ rec }: { rec: Rec }) {
  const [r, setR] = useState<{ artist: Rec[]; label: Rec[] } | null>(null), mine = useStore((s) => s.mine);
  useEffect(() => { let on = true; setR(null); records.related(rec).then((x) => { if (on) setR(x); }, () => {}); return () => { on = false; }; }, [rec]);
  if (!r || mine || !(r.artist.length + r.label.length)) return null;
  return <p className="more">{r.artist.length > 0 && <button onClick={() => go.tuck(r.artist)}>{num(r.artist.length)} more by this artist</button>}{r.label.length > 0 && <button onClick={() => go.tuck(r.label)}>{num(r.label.length)} more on this label</button>}</p>;
}

/** Under the crate: where I am in it, and what I can do with all of it. */
export function CrateLine({ flat }: { /** The covers are laid out already. */ flat?: boolean }) {
  const { n, front, left, view, wall, turned, playing, mine } = useStore(useShallow((s) => ({ n: s.deck.length, front: s.front, left: s.left, view: s.view, wall: s.wall, turned: s.turned, playing: s.playing, mine: s.mine }))), rec = useFront();
  if (!n || !rec || view === 'planet') return null;
  const at = wall ? <p><b>{num(n)}</b> {n === 1 ? 'record' : 'records'}</p> : <p><b>{num(front + 1)}</b> of {num(n)}</p>;
  if (view === 'record') return <div className="crateline">{at}{records.links.player(rec) && <button onClick={() => go.play(playing?.id === rec.id ? null : rec)}>{playing?.id === rec.id ? 'Stop' : 'Play'}</button>}<button onClick={go.turn}>{turned ? 'Turn it back' : 'Turn it over'}</button><button onClick={go.putBack}>Put it back</button></div>;
  return (
    <div className="crateline">{at}
      {!mine && <button onClick={go.deal}>{!left ? 'Start over' : left > records.DECK ? `Next ${num(records.DECK)}` : `Last ${num(left)}`}{left > records.DECK && <span>{num(left)} left</span>}</button>}
      {!flat && <button onClick={() => go.wall()}>{wall ? 'Put them back' : 'Lay them all out'}</button>}
    </div>
  );
}
