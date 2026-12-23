/**
 * My crates, held in memory and written to the browser's database after every change. A change is written whole or not at all:
 * if the browser refuses, memory is thrown away and read again, so what I see is what is really kept.
 */
import type { Entry, Playlist, Video } from '@shared/types';
import { done, tx } from '../db';

export type PlaylistRow = Omit<Playlist, 'count'> & { deletedAt: string | null };
export type EntryRow = Entry & { deletedAt: string | null };
export type VideoRow = { key: string; releaseId: number; trackKey: string; video: Video; updatedAt: string };
type Rows = { playlists: PlaylistRow; entries: EntryRow; videos: VideoRow };
const TABLES = ['playlists', 'entries', 'videos'] as const;
type Table = (typeof TABLES)[number];

export class Shelf {
  playlists = new Map<string, PlaylistRow>(); entries = new Map<string, EntryRow>(); videos = new Map<string, VideoRow>();
  /** What still has to be written. A null row was removed. */
  dirty: { [T in Table]: Map<string, Rows[T] | null> } = { playlists: new Map(), entries: new Map(), videos: new Map() };
  put<T extends Table>(table: T, key: string, row: Rows[T]): void { (this[table] as Map<string, Rows[T]>).set(key, row); this.dirty[table].set(key, row as never); }
  drop(table: Table, key: string): void { this[table].delete(key); this.dirty[table].set(key, null); }
}

let shelf: Promise<Shelf> | null = null;
const load = (): Promise<Shelf> => (shelf ??= tx([...TABLES], 'readonly', async (at) => {
  const s = new Shelf(), [ps, es, vs] = await Promise.all([done<PlaylistRow[]>(at('playlists').getAll()), done<EntryRow[]>(at('entries').getAll()), done<VideoRow[]>(at('videos').getAll())]);
  for (const p of ps) s.playlists.set(p.id, p);
  for (const e of es) s.entries.set(e.id, e);
  for (const v of vs) s.videos.set(v.key, v);
  return s;
}).catch((e: unknown) => { shelf = null; throw e; }));

/** Other tabs hold a shelf of their own. */
const wire = typeof BroadcastChannel === 'undefined' ? null : new BroadcastChannel('world-crate');
const heard = new Set<() => void>();
wire?.addEventListener('message', () => { shelf = null; heard.forEach((f) => f()); });
export const onOtherTab = (f: () => void): (() => void) => { heard.add(f); return () => { heard.delete(f); }; };

let line: Promise<unknown> = Promise.resolve(); // one at a time
const inTurn = <T>(run: () => Promise<T>): Promise<T> => { const next = line.then(run, run); line = next.catch(() => {}); return next; };

export const look = <T>(fn: (s: Shelf) => T): Promise<T> => inTurn(async () => fn(await load()));
export const change = <T>(fn: (s: Shelf) => T): Promise<T> => inTurn(async () => {
  const s = await load();
  try {
    const out = fn(s), names = TABLES.filter((t) => s.dirty[t].size);
    if (names.length) {
      await tx(names, 'readwrite', (at) => { for (const t of names) for (const [key, row] of s.dirty[t]) { if (row) at(t).put(row); else at(t).delete(key); } });
      for (const t of names) s.dirty[t].clear();
      wire?.postMessage('changed');
      // Ask the browser not to clear this when it runs out of room. It may say no, or ask me.
      if (typeof navigator !== 'undefined') void navigator.storage?.persisted?.().then((yes) => { if (!yes) return navigator.storage.persist(); }).catch(() => {});
    }
    return out;
  } catch (e) { shelf = null; throw e; }
});
/** For tests: forget what is in memory, as a reload would. */
export const reload = (): void => { shelf = null; };
