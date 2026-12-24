/** My own crates: what I wrote about the record at the front, and what I can do with a crate, and with all of them. */
import { useEffect, useRef, useState } from 'react';
import { useShallow } from 'zustand/react/shallow';
import type { Kept, MyCrate, Rec } from '@shared/types';
import { go, say, useStore } from '../core/store';
import * as kept from '../kept';
import * as records from '../records';
import { inMenu, useMenu } from './keys';
import { NewCrate, useFront } from './record';
import { momentsIn, pressing, some, tempoOf, voiceOf } from './words';

export const useKeptFront = (): Kept | undefined => { const rec = useFront(); return useStore((s) => go.isKept(rec, s)); };
export const useMyCrate = (): MyCrate | undefined => useStore((s) => s.crates.find((c) => c.id === s.mine));

const ROOTS = ['C', 'C♯', 'D', 'E♭', 'E', 'F', 'F♯', 'G', 'A♭', 'A', 'B♭', 'B'], KEYS = ROOTS.flatMap((r) => [`${r} major`, `${r} minor`]);

/** What I wrote about it, its tempo and its key. Kept as I type. */
export function Notes({ k }: { k: Kept }) {
  const [note, setNote] = useState(k.note), [bpm, setBpm] = useState(k.bpm === null ? '' : String(k.bpm)), taps = useRef<number[]>([]), late = useRef<ReturnType<typeof setTimeout>>(undefined), last = useRef<Parameters<typeof kept.edit>[1]>({});
  const flush = (): void => { clearTimeout(late.current); if (Object.keys(last.current).length) { void go.mine(kept.edit(k.id, last.current)); last.current = {}; } };
  const keep = (p: Parameters<typeof kept.edit>[1]): void => { last.current = { ...last.current, ...p }; clearTimeout(late.current); late.current = setTimeout(flush, 500); };
  useEffect(() => flush, []); // eslint-disable-line
  const tempo = (text: string): void => { const t = text.replace(',', '.').replace(/[^\d.]/g, '').slice(0, 5), n = Number(t); setBpm(t); if (!t || (n >= 20 && n <= 400)) keep({ bpm: t ? n : null }); };
  const tap = (at: number): void => { taps.current = [...taps.current.slice(-15), at]; const n = tempoOf(taps.current); if (n) tempo(String(n)); };
  const video = k.rec.video, moments = momentsIn(note);
  return (
    <div className="notes">
      <textarea value={note} aria-label="Note" placeholder="Note. Write a time, like 1:42 drum break, and it becomes a link." maxLength={4000} onChange={(e) => { setNote(e.target.value); keep({ note: e.target.value }); }} onBlur={flush} />
      <div className="measure">
        <label>BPM<input value={bpm} inputMode="decimal" onChange={(e) => tempo(e.target.value)} onBlur={flush} /></label>
        <button onPointerDown={(e) => tap(e.timeStamp)} onClick={(e) => { if (e.detail === 0) tap(e.timeStamp); }}>Tap</button>
        <label>Key<select value={k.key ?? ''} onChange={(e) => { void go.mine(kept.edit(k.id, { key: e.target.value || null })); }}><option value="" />{k.key && !KEYS.includes(k.key) && <option>{k.key}</option>}{KEYS.map((x) => <option key={x}>{x}</option>)}</select></label>
      </div>
      {moments.length > 0 && <p className="moments">{moments.map((m, i) => (video ? <a key={i} href={records.links.video(k.rec, m.seconds)!} target="_blank" rel="noopener noreferrer"><b>{m.time}</b> {m.text}</a> : <span key={i}><b>{m.time}</b> {m.text}</span>))}</p>}
    </div>
  );
}

const date = (iso: string): string => new Date(iso).toLocaleDateString('en', { day: 'numeric', month: 'long', year: 'numeric' });
/** Brings back what a file or one of the browser's own copies holds, in place of everything that is here now. */
function Restore({ close }: { close: () => void }) {
  const [copies, setCopies] = useState<kept.Copy[]>([]), file = useRef<HTMLInputElement>(null);
  useEffect(() => { kept.copies().then(setCopies, () => {}); }, []);
  const back = async (what: Promise<unknown>): Promise<void> => {
    try { const r = await kept.restore(await what); await go.mine(Promise.resolve(r.mine)); go.openMine(r.mine.target); say(`${some(r.records, 'record')} in ${some(r.crates, 'crate')} are back`, () => { void go.mine(r.undo()).then(() => go.openMine()); }); close(); }
    catch (e) { say(e instanceof SyntaxError ? 'This file is not a World Crate backup.' : (e as Error).message); }
  };
  return (
    <ul className="menu up">
      <li><button onClick={() => file.current?.click()}><span>From a file</span></button><input ref={file} type="file" accept=".json,application/json" hidden onChange={(e) => { const f = e.target.files?.[0]; if (f) void back(f.text().then((t) => JSON.parse(t) as unknown)); e.target.value = ''; }} /></li>
      {copies.map((c) => <li key={c.name}><button onClick={() => void back(kept.copy(c.name))}><span>{date(c.savedAt)}</span><em>{some(c.records, 'record')}</em></button></li>)}
      {!copies.length && <li className="none">This browser has no copies of its own yet. It keeps one for every day you open the site.</li>}
    </ul>
  );
}

/** Name, color and end of the open crate, then what concerns all of them. `rename` lets the big line follow while I type. */
export function CrateTools({ crate, rename }: { crate: MyCrate; rename: (name: string | null) => void }) {
  const { crates, all } = useStore(useShallow((s) => ({ crates: s.crates, all: s.kept }))), [name, setName] = useState(crate.name), [open, setOpen] = useState(false), box = useRef<HTMLDivElement>(null);
  useEffect(() => { setName(crate.name); rename(null); }, [crate.id, crate.name]); // eslint-disable-line
  useMenu(open, box, () => setOpen(false));
  const save = (): void => { rename(null); if (name.trim() && name.trim() !== crate.name) void go.mine(kept.editCrate(crate.id, { name })); else setName(crate.name); };
  const drop = async (): Promise<void> => {
    try { const n = all.filter((k) => k.crateId === crate.id).length, r = await kept.dropCrate(crate.id); await go.mine(Promise.resolve(r.mine)); go.openMine(r.mine.target); say(`${crate.name} is gone${n ? `, with ${some(n, 'record')}` : ''}`, () => { void go.mine(r.undo()).then(() => go.openMine(crate.id)); }); }
    catch (e) { say((e as Error).message); }
  };
  return (
    <div className="tools">
      <div><span>This crate</span><input value={name} aria-label="Name of this crate" maxLength={80} onChange={(e) => { setName(e.target.value); rename(e.target.value); }} onBlur={save} onKeyDown={(e) => { if (e.key === 'Enter') e.currentTarget.blur(); if (e.key === 'Escape') { setName(crate.name); rename(null); e.stopPropagation(); } }} />
        <fieldset><legend className="sr">Color of this crate</legend>{kept.COLORS.map((c, i) => <button key={c} aria-label={`Color ${i + 1}`} aria-pressed={c === crate.color} style={{ background: c }} onClick={() => { void go.mine(kept.editCrate(crate.id, { color: c })); }} />)}</fieldset>
        <button className="link" onClick={() => void drop()}>Delete</button></div>
      <div onKeyDown={open ? inMenu : undefined}><span>All crates</span><NewCrate done={(id) => go.openMine(id)} />
        <button className="link" onClick={() => kept.saveFile(`world-crate-${kept.day()}.csv`, 'text/csv', kept.toCsv(crates, all))}>Spreadsheet</button>
        <button className="link" onClick={() => { void kept.makeBackup().then((b) => kept.saveFile(`world-crate-backup-${kept.day()}.json`, 'application/json', JSON.stringify(b)), (e: Error) => say(e.message)); }}>Backup</button>
        <button className="link" onClick={() => setOpen(!open)} aria-expanded={open}>Restore</button>{open && <div ref={box}><Restore close={() => setOpen(false)} /></div>}</div>
    </div>
  );
}

/** In my crates the big lines are the names of the crates, so the record at the front is named here. */
export function Who({ rec }: { rec: Rec }) {
  const [who, ...rest] = voiceOf(rec); return <p className="facts who"><span><b>{who}</b>{rest.length > 0 && `, ${rest.join(', ')}`}</span><span>{pressing(rec)}</span></p>;
}
