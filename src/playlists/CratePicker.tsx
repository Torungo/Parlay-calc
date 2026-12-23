import { useEffect, useMemo, useRef, useState, type KeyboardEvent } from 'react';
import type { Playlist } from '@shared/types';
import { MiniCrate } from '@/crate';
import { Button, Icon } from '@/ui';
import { CrateForm, freshCrate } from './CrateForm';
import { fold } from './logic';
import { SearchField } from './parts';
import { coversOf, usePlaylists } from './store';

type Props = {
  /** Puts it in. `rect` is where the chosen crate stands. */
  onPick: (p: Playlist, rect: DOMRect) => Promise<void> | void;
  /** This crate cannot be chosen. */
  not?: string;
  /** Crates that already hold it, by id. */
  has?: Set<string>;
  verb: string;
};
/** Small crates to drop a record into. Type to filter, 1 to 9 or Enter to choose. */
export function CratePicker({ onPick, not, has, verb }: Props) {
  const { list, entries, lastUsed, status, error, load } = usePlaylists();
  const [q, setQ] = useState(''), [at, setAt] = useState<string | null>(null), [making, setMaking] = useState<string | null>(null), [busy, setBusy] = useState<string | null>(null);
  const box = useRef<HTMLUListElement>(null);
  const shown = useMemo(() => { const w = fold(q).split(/\s+/).filter(Boolean); return list.filter((p) => p.id !== not && w.every((x) => fold(`${p.name} ${p.label}`).includes(x))); }, [list, q, not]);
  const sel = shown.find((p) => p.id === at) ?? shown.find((p) => p.id === lastUsed) ?? shown[0];
  useEffect(() => { if (sel) box.current?.querySelector(`[data-id="${sel.id}"]`)?.scrollIntoView({ block: 'nearest' }); }, [sel?.id]); // eslint-disable-line

  const pick = async (p: Playlist): Promise<void> => {
    if (busy) return;
    const el = box.current?.querySelector(`[data-id="${p.id}"] .pl-target-crate`);
    setAt(p.id); setBusy(p.id);
    await onPick(p, (el ?? box.current ?? document.body).getBoundingClientRect());
    setBusy(null);
  };
  const onKeyDown = (e: KeyboardEvent): void => {
    if (e.ctrlKey || e.metaKey || e.altKey || making !== null) return;
    const typing = e.target instanceof HTMLInputElement, onButton = e.target instanceof HTMLButtonElement;
    const cols = box.current ? getComputedStyle(box.current).gridTemplateColumns.split(' ').length : 1;
    const step = e.key === 'ArrowDown' ? cols : e.key === 'ArrowUp' ? -cols : e.key === 'ArrowRight' && !q ? 1 : e.key === 'ArrowLeft' && !q ? -1 : 0;
    if (step && shown.length) {
      e.preventDefault(); e.stopPropagation();
      const i = shown.findIndex((p) => p.id === sel?.id), to = shown[Math.max(0, Math.min(shown.length - 1, i + step))];
      setAt(to.id);
      if (onButton) box.current?.querySelector<HTMLElement>(`[data-id="${to.id}"]`)?.focus();
    } else if (/^[1-9]$/.test(e.key) && !q) {
      e.preventDefault(); e.stopPropagation();
      const p = shown[Number(e.key) - 1];
      if (p && !e.repeat) void pick(p);
    } else if (e.key === 'Enter' && typing) {
      e.preventDefault(); e.stopPropagation();
      if (e.repeat) return;
      if (sel) void pick(sel); else if (status === 'ready') setMaking(q.trim());
    }
  };

  if (making !== null || (status === 'ready' && !list.some((p) => p.id !== not))) return <CrateForm start={freshCrate(list, making ?? '')} submit={`Make it and ${verb}`} onCancel={() => { if (making !== null) setMaking(null); }} canCancel={making !== null}
    onSubmit={async (f) => { const p = await usePlaylists.getState().create(f); if (p) await onPick(p, document.querySelector('.pl-form-crate')?.getBoundingClientRect() ?? new DOMRect()); }} />;
  return <div className="pl-picker" onKeyDown={onKeyDown}>
    <SearchField first label="Find a crate" placeholder="Type to find a crate" value={q} onChange={(v) => { setQ(v); setAt(null); }} />
    {status === 'error' ? <div className="pl-state"><p>{error}</p><Button onClick={() => void load()}>Try again</Button></div>
      : <ul ref={box} className="pl-targets" aria-label="Your crates">
        {shown.map((p, i) => <li key={p.id}><button type="button" data-id={p.id} className="pl-target" data-selected={p.id === sel?.id} data-busy={busy === p.id} aria-keyshortcuts={!q && i < 9 ? String(i + 1) : undefined} onFocus={() => setAt(p.id)} onClick={() => void pick(p)}>
          <span className="pl-target-crate"><MiniCrate playlist={p} covers={coversOf(entries[p.id])} size="sm" /></span>
          {has?.has(p.id) && busy !== p.id && <span className="pl-target-note"><Icon name="check" size={14} />Already in here</span>}
          {!q && i < 9 && <kbd aria-hidden>{i + 1}</kbd>}
        </button></li>)}
        <li><button type="button" className="pl-target pl-target-new" onClick={() => setMaking(q.trim())}><Icon name="plus" size={26} /><b>{q.trim() && !shown.length ? `Make "${q.trim()}"` : 'New crate'}</b></button></li>
      </ul>}
  </div>;
}
