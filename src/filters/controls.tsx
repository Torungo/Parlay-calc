import { DECADES, GENRES, type Filters, type Mode } from '@shared/types';
import { Range } from '@/app/Range';
import { useState } from 'react';
import { decadeName } from '@/lib/format';
import { useApp } from '@/state/app';
import { keepStyle } from './genre-styles';
import { Options } from './Options';
import { MODE_HELP, modeWords, RARITY_MID, rarityWords } from './words';

export const setFilters = (p: Partial<Filters>): void => useApp.getState().setFilters(p);
const change = <K extends keyof Filters>(k: K, v: Filters[K]) => { if (useApp.getState().filters[k] !== v) setFilters({ [k]: v }); };
export const CLEAR: Partial<Filters> = { genre: null, style: null, decade: null, mode: 'released', rarity: RARITY_MID };

type Done = { onDone?: () => void };
export function GenreOptions({ onDone }: Done) {
  const { genre, style } = useApp((s) => s.filters);
  return <Options label="Genre" columns={2} value={genre} options={[{ value: null, text: 'Any genre' }, ...GENRES.map((g) => ({ value: g as string, text: g as string }))]} onPick={(g) => { if (g !== genre) setFilters({ genre: g, style: keepStyle(g, style) }); onDone?.(); }} />;
}
const newestFirst = [...DECADES].reverse();
export function DecadeOptions({ onDone, columns = 3 }: Done & { columns?: number }) {
  const decade = useApp((s) => s.filters.decade);
  return <Options label="Decade" columns={columns} value={decade} options={[{ value: null, text: 'Any' }, ...newestFirst.map((d) => ({ value: d as number, text: decadeName(d) }))]} onPick={(d) => { change('decade', d); onDone?.(); }} />;
}
export function ModeOptions({ onDone }: Done) {
  const mode = useApp((s) => s.filters.mode);
  return (
    <div className="flt-mode">
      <Options label="Where the music is from" columns={2} value={mode} options={(['released', 'artists'] as Mode[]).map((m) => ({ value: m, text: modeWords(m) }))} onPick={(m) => { change('mode', m); onDone?.(); }} />
      <p className="flt-help">{MODE_HELP}</p>
    </div>
  );
}
export function RaritySlider() {
  const rarity = useApp((s) => s.filters.rarity);
  const [draft, setDraft] = useState<number | null>(null);
  return (
    <div className="flt-rarity">
      <p className="flt-rarity-now" aria-hidden>{rarityWords(draft ?? rarity)}</p>
      <Range label="Rarity" value={rarity} max={100} step={5} text={rarityWords} onCommit={(v) => change('rarity', v)} onDraft={setDraft}><span className="flt-mid" /></Range>
      <p className="flt-ends" aria-hidden><span>Well known</span><span>Almost nobody has this</span></p>
      <p className="flt-help">Goes by how many people on Discogs own the record. The middle mixes everything.</p>
    </div>
  );
}
