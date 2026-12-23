import { useState, type FormEvent } from 'react';
import { PLAYLIST_COLORS, type Playlist, type PlaylistType } from '@shared/types';
import { MiniCrate } from '@/crate';
import { Button } from '@/ui';
import { Segments } from './parts';

type Fields = Pick<Playlist, 'name' | 'type' | 'color' | 'label'>;
const COLOR_NAMES: Record<string, string> = { '#ff6a2c': 'Orange', '#e8c33c': 'Yellow', '#7fb069': 'Green', '#4fa3a5': 'Teal', '#5b8def': 'Blue', '#c86fc9': 'Pink', '#d94f4f': 'Red', '#d8d2c4': 'Cream' };
const BLURB: Record<PlaylistType, string> = {
  samples: 'For chopping. Each record gets markers, tempo, key, tags and a status.',
  songs: 'For listening. Play the crate from front to back.',
};
/** A new crate gets a color that is not on the shelf yet. */
export const freshCrate = (list: Playlist[], name = '', type: PlaylistType = 'samples'): Fields => ({ name, type, label: '', color: PLAYLIST_COLORS.find((c) => list.every((p) => p.color !== c)) ?? PLAYLIST_COLORS[list.length % PLAYLIST_COLORS.length] });

/** Make or change a crate, with the crate itself showing every choice. */
export function CrateForm({ start, count = 0, covers = [], submit, onSubmit, onCancel, canCancel = true }: { start: Fields; count?: number; covers?: (string | null)[]; submit: string; onSubmit: (f: Fields) => Promise<unknown> | void; onCancel: () => void; canCancel?: boolean }) {
  const [f, setF] = useState(start), [busy, setBusy] = useState(false);
  const set = (p: Partial<Fields>): void => setF((x) => ({ ...x, ...p }));
  const name = f.name.trim(), label = f.label.trim();
  const go = async (e: FormEvent): Promise<void> => { e.preventDefault(); if (!name || busy) return; setBusy(true); await onSubmit({ ...f, name, label }); setBusy(false); };
  return <form className="pl-form" onSubmit={(e) => void go(e)}>
    <div className="pl-form-crate" aria-hidden><MiniCrate playlist={{ name: name || 'New crate', color: f.color, label, count, type: f.type }} covers={covers} size="lg" /></div>
    <div className="pl-form-fields">
      <label><span>Name</span><input className="field" data-first autoFocus value={f.name} maxLength={80} autoComplete="off" onChange={(e) => set({ name: e.target.value })} /></label>
      <div><span id="pl-type">What is it for</span><Segments label="What is it for" value={f.type} onPick={(type) => set({ type })} options={[{ value: 'samples', text: 'Samples' }, { value: 'songs', text: 'Songs' }]} /><p>{BLURB[f.type]}</p></div>
      <label><span>Label on the tab</span><input className="field" value={f.label} maxLength={24} autoComplete="off" placeholder="Optional, for example Drums" onChange={(e) => set({ label: e.target.value })} /></label>
      <fieldset className="pl-swatches"><legend>Color</legend>{PLAYLIST_COLORS.map((c) => <label key={c} title={COLOR_NAMES[c]}><input type="radio" name="crate-color" className="sr" checked={f.color === c} onChange={() => set({ color: c })} /><span style={{ background: c }} /><span className="sr">{COLOR_NAMES[c]}</span></label>)}</fieldset>
      <div className="pl-form-end">{canCancel && <Button onClick={onCancel}>Cancel</Button>}<Button kind="main" type="submit" disabled={!name || busy}>{submit}</Button></div>
    </div>
  </form>;
}
