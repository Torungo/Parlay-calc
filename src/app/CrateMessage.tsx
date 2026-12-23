import { byId } from '@shared/countries';
import type { WidenOption } from '@shared/types';
import { count } from '@/lib/format';
import type { CrateMessageProps } from '@/props';
import { useApp } from '@/state/app';
import { Button } from '@/ui';
import { crateNote, failNote, fallbackWiden, type Note } from './sentences';
import { setShell } from './shell';

export const countryName = (id: string | null): string => (id && byId[id]?.name) || 'this country';

/** The note for a crate, shared with the layout so it knows whether to show one. */
export function noteFor({ crate, error }: Pick<CrateMessageProps, 'crate' | 'error'>): Note | null {
  if (error) return failNote(error);
  if (!crate) return null;
  const c = byId[crate.countryId];
  return crateNote(crate, countryName(crate.countryId), !!c && c.discogs.length === 0);
}

/**
 * Says what is going on with a crate and what I can do next.
 * With sleeves in the crate it is one quiet row above them; without any it takes their place.
 */
export function CrateMessage({ crate, error, onWiden, onRetry }: CrateMessageProps) {
  const filters = useApp((s) => s.filters);
  const note = noteFor({ crate, error });
  if (!note) return null;
  const empty = !crate?.cards.length;
  const token = error?.code === 'no_token' || error?.code === 'bad_token';
  const ways: WidenOption[] = note.widen && crate ? (crate.widen.length ? crate.widen : fallbackWiden(filters)) : [];
  const p = note.progress;
  return (
    <div className="app-note" data-empty={empty} data-bad={!!error} role="status">
      <div className="app-note-words">
        <p className="app-note-title">{note.title}</p>
        {note.body && <p className="app-note-body">{note.body}</p>}
        {error?.code === 'server_down' && <p className="app-note-body">In the World Crate folder, open <code>start.bat</code> or run <code>npm start</code>.</p>}
        {token && <p className="app-note-body">{error.code === 'no_token' ? 'It is free, and it stays on this computer.' : 'It may have been replaced or copied without its last letters.'}</p>}
      </div>
      {p && <div className="app-progress" role="progressbar" aria-label="Artists checked" aria-valuemin={0} aria-valuemax={p.known} aria-valuenow={p.checked}><span style={{ transform: `scaleX(${p.known ? p.checked / p.known : 0})` }} /></div>}
      {(ways.length > 0 || note.retry || token) && (
        <div className="app-note-ways">
          {token && <Button kind="main" onClick={() => setShell({ setup: true })}>Show the steps</Button>}
          {note.retry && <Button kind={empty ? 'main' : undefined} onClick={onRetry}>Try again</Button>}
          {ways.map((w) => <button key={w.id} type="button" className="btn app-way" onClick={() => onWiden(w)}>{w.label}{w.total !== null && <span>{count(w.total)}<span className="sr"> records</span></span>}</button>)}
          {empty && error && <Button kind="quiet" onClick={() => useApp.getState().toShelf()}>Open your crates</Button>}
        </div>
      )}
    </div>
  );
}
