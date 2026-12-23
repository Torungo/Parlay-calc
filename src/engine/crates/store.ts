/** Crates and what is in them. All ordering, soft delete and undo rules live here. */
import type { Entry, EntryPatch, EntryQuery, Playlist, Video } from '@shared/types';
import { ApiFailure } from '../errors';
import { sameSong, Songs } from '../songs';
import { matches } from './search';
import { change, look, type EntryRow, type PlaylistRow, type Shelf } from './shelf';
import { bad, type EntryFields } from './validate';

const now = (): string => new Date().toISOString(), uid = (): string => crypto.randomUUID();
const KEEP_DELETED_DAYS = 30;
/** Rows deleted more than 30 days ago are gone for good. */
export const purge = (at = Date.now()): Promise<void> => change((s) => {
  const cut = new Date(at - KEEP_DELETED_DAYS * 86_400_000).toISOString(), old = (r: { deletedAt: string | null }) => r.deletedAt !== null && r.deletedAt < cut;
  for (const p of [...s.playlists.values()]) if (old(p)) s.drop('playlists', p.id);
  for (const e of [...s.entries.values()]) if (old(e) || !s.playlists.has(e.playlistId)) s.drop('entries', e.id); // a crate takes its records with it
});

// ---------- Reading ----------
type Placed = { id: string; position: number; deletedAt: string | null };
const inOrder = <T extends Placed & ({ createdAt: string } | { addedAt: string })>(rows: Iterable<T>): T[] => {
  const at = (r: T) => ('createdAt' in r ? r.createdAt : r.addedAt);
  return [...rows].sort((a, b) => a.position - b.position || (at(a) < at(b) ? -1 : at(a) > at(b) ? 1 : 0) || (a.id < b.id ? -1 : 1));
};
const inside = (s: Shelf, playlistId: string): EntryRow[] => inOrder([...s.entries.values()].filter((e) => e.playlistId === playlistId));
const live = <T extends Placed>(rows: T[]): T[] => rows.filter((r) => r.deletedAt === null);
const toPlaylist = (s: Shelf, { deletedAt: _d, ...p }: PlaylistRow): Playlist => { let count = 0; for (const e of s.entries.values()) if (e.playlistId === p.id && e.deletedAt === null) count++; return { ...p, count }; };
/** A link I pasted for this track wins over the one stored with the entry, the same as on the record itself. */
const toEntry = (s: Shelf, { deletedAt: _d, ...e }: EntryRow): Entry => { const v = s.videos.get(`${e.release.id}:${e.track?.key ?? '*'}`); return v ? { ...e, video: v.video } : e; };
const plain = ({ deletedAt: _d, ...e }: EntryRow): Entry => e;

const NO_CRATE = () => new ApiFailure('not_found', 'That crate does not exist.'), NO_ENTRY = () => new ApiFailure('not_found', 'That record is not in any crate.');
const crate = (s: Shelf, id: string): PlaylistRow => { const p = s.playlists.get(id); if (!p || p.deletedAt !== null) throw NO_CRATE(); return p; };
const entry = (s: Shelf, id: string): EntryRow => { const e = s.entries.get(id); if (!e || e.deletedAt !== null || s.playlists.get(e.playlistId)?.deletedAt !== null) throw NO_ENTRY(); return e; };
const crates = (s: Shelf): Playlist[] => live(inOrder(s.playlists.values())).map((p) => toPlaylist(s, p));
const everything = (s: Shelf): EntryRow[] => live(inOrder(s.playlists.values())).flatMap((p) => live(inside(s, p.id)));
const touch = (s: Shelf, id: string): void => { const p = s.playlists.get(id); if (p) s.put('playlists', id, { ...p, updatedAt: now() }); };

/**
 * New order for the live rows. Deleted rows stay right behind the row they used to follow, so undo puts them back in place.
 * Ids that are missing from the request (added a moment ago in another tab) keep their order at the end.
 */
function reorder<T extends Placed>(rows: T[], ids: string[], put: (r: T) => void): void {
  const by = new Map(rows.map((r) => [r.id, r])), here = new Set(live(rows).map((r) => r.id));
  for (const id of ids) if (!here.has(id)) throw bad('The order lists something that is not here. Reload and try again.');
  const behind = new Map<string, string[]>([['', []]]);
  let last = '';
  for (const { id } of rows) if (here.has(id)) { last = id; behind.set(id, []); } else behind.get(last)!.push(id);
  const wanted = [...ids, ...[...here].filter((id) => !ids.includes(id))];
  [...behind.get('')!, ...wanted.flatMap((id) => [id, ...behind.get(id)!])].forEach((id, position) => { const r = by.get(id)!; if (r.position !== position) put({ ...r, position }); });
}
const reorderCrates = (s: Shelf, ids: string[]): void => reorder(inOrder(s.playlists.values()), ids, (p) => s.put('playlists', p.id, p));

// ---------- Crates ----------
export const listPlaylists = (): Promise<Playlist[]> => look(crates);
export const createPlaylist = (p: Pick<Playlist, 'name' | 'type' | 'color' | 'label'>): Promise<Playlist> => change((s) => {
  const id = uid(), at = now(), row: PlaylistRow = { id, ...p, position: Math.max(-1, ...[...s.playlists.values()].map((x) => x.position)) + 1, createdAt: at, updatedAt: at, deletedAt: null };
  s.put('playlists', id, row);
  return toPlaylist(s, row);
});
export const updatePlaylist = (id: string, p: Partial<Pick<Playlist, 'name' | 'type' | 'color' | 'label'>>): Promise<Playlist> => change((s) => {
  const row = { ...crate(s, id), ...p, updatedAt: now() };
  s.put('playlists', id, row);
  return toPlaylist(s, row);
});
export const deletePlaylist = (id: string): Promise<void> => change((s) => { const p = s.playlists.get(id); if (!p) throw NO_CRATE(); if (p.deletedAt === null) s.put('playlists', id, { ...p, deletedAt: now() }); });
/** Its records were never touched, so they come back as they were, in the same order. */
export const restorePlaylist = (id: string): Promise<Playlist> => change((s) => { const p = s.playlists.get(id); if (!p) throw NO_CRATE(); const row = { ...p, deletedAt: null }; s.put('playlists', id, row); return toPlaylist(s, row); });
export const duplicatePlaylist = (id: string): Promise<Playlist> => change((s) => {
  const from = crate(s, id), copy = uid(), at = now(), taken = new Set(crates(s).map((p) => p.name));
  let name = '', n = 1;
  do { const tail = n === 1 ? ' copy' : ` copy ${n}`; name = from.name.slice(0, 80 - tail.length) + tail; n++; } while (taken.has(name));
  s.put('playlists', copy, { ...from, id: copy, name, createdAt: at, updatedAt: at });
  live(inside(s, id)).forEach((e, position) => { const eid = uid(); s.put('entries', eid, { ...e, id: eid, playlistId: copy, position, markers: e.markers.map((m) => ({ ...m, id: uid() })) }); });
  const order = crates(s).map((p) => p.id).filter((x) => x !== copy);
  order.splice(order.indexOf(id) + 1, 0, copy);
  reorderCrates(s, order);
  return toPlaylist(s, s.playlists.get(copy)!);
});
export const orderPlaylists = (ids: string[]): Promise<void> => change((s) => reorderCrates(s, ids));

// ---------- Records in them ----------
/** Every record exactly as stored, in shelf order. For backups. */
export const allEntries = (): Promise<Entry[]> => look((s) => everything(s).map(plain));
export const listEntries = (playlistId: string): Promise<Entry[]> => look((s) => { crate(s, playlistId); return live(inside(s, playlistId)).map((e) => toEntry(s, e)); });
type Kept = Pick<Entry, 'release' | 'track'>;
const exact = (a: Kept, b: Kept): boolean => a.release.id === b.release.id && (a.track?.key ?? null) === (b.track?.key ?? null);
/** The same song from another release counts as the same: a track against a track, a whole record against a whole record. */
export const sameThing = (a: Kept, b: Kept): boolean => exact(a, b) || (a.track && b.track ? sameSong({ title: a.track.title, artist: a.release.artist }, { title: b.track.title, artist: b.release.artist }) : !a.track && !b.track && new Songs([a.release]).has(b.release));
const twin = (s: Shelf, playlistId: string, e: Kept, same: typeof exact, not = ''): EntryRow | null => live(inside(s, playlistId)).find((x) => x.id !== not && same(x, e)) ?? null;
const end = (s: Shelf, playlistId: string): number => Math.max(-1, ...inside(s, playlistId).map((e) => e.position)) + 1;

/** `existing` is true when that song was already there: nothing is written and that entry comes back. `anyway` only looks for this very record and track. */
export const addEntry = (playlistId: string, e: EntryFields, anyway = false): Promise<{ entry: Entry; existing: boolean }> => change((s) => {
  crate(s, playlistId);
  const there = twin(s, playlistId, e, exact) ?? (anyway ? null : twin(s, playlistId, e, sameThing));
  if (there) return { entry: toEntry(s, there), existing: true };
  const row: EntryRow = { id: uid(), playlistId, position: end(s, playlistId), addedAt: now(), ...e, deletedAt: null };
  s.put('entries', row.id, row);
  touch(s, playlistId);
  return { entry: toEntry(s, row), existing: false };
});
export const updateEntry = (id: string, p: EntryPatch): Promise<Entry> => change((s) => {
  const e = entry(s, id), next: EntryRow = { ...e, ...p };
  if (next.playlistId !== e.playlistId) {
    const to = crate(s, next.playlistId);
    if (twin(s, to.id, e, exact, id)) throw bad(`It is already in ${to.name}.`);
    next.position = end(s, to.id);
    touch(s, e.playlistId);
  }
  s.put('entries', id, next);
  touch(s, next.playlistId);
  return toEntry(s, next);
});
export const deleteEntry = (id: string): Promise<void> => change((s) => { const e = s.entries.get(id); if (!e) throw NO_ENTRY(); if (e.deletedAt === null) { s.put('entries', id, { ...e, deletedAt: now() }); touch(s, e.playlistId); } });
const untouched = (e: Entry): boolean => !e.note && !e.markers.length && e.bpm === null && !e.musicalKey && !e.tags.length && e.status === 'to-chop';
/** Undo never fails and never loses work: if the record was saved again meanwhile, the plain new copy steps aside for the old one. */
export const restoreEntry = (id: string): Promise<Entry> => change((s) => {
  const e = s.entries.get(id);
  if (!e) throw NO_ENTRY();
  crate(s, e.playlistId);
  if (e.deletedAt === null) return toEntry(s, e);
  const again = twin(s, e.playlistId, e, exact, id), row = { ...e, deletedAt: null };
  if (again && untouched(again)) s.put('entries', again.id, { ...again, deletedAt: now() });
  s.put('entries', id, row);
  touch(s, e.playlistId);
  return toEntry(s, row);
});
export const orderEntries = (playlistId: string, ids: string[]): Promise<void> => change((s) => { crate(s, playlistId); reorder(inside(s, playlistId), ids, (e) => s.put('entries', e.id, e)); touch(s, playlistId); });
export const searchEntries = (q: EntryQuery): Promise<Entry[]> => look((s) => {
  if (q.playlistId) crate(s, q.playlistId);
  return everything(s).map((e) => toEntry(s, e)).filter((e) => matches(e, s.playlists.get(e.playlistId)!.type, q));
});

// ---------- Everything at once ----------
export type PastedVideo = { releaseId: number; trackKey: string; video: Video };
export const pastedVideos = (): Promise<PastedVideo[]> => look((s) => [...s.videos.values()].map(({ releaseId, trackKey, video }) => ({ releaseId, trackKey, video })).sort((a, b) => a.releaseId - b.releaseId || (a.trackKey < b.trackKey ? -1 : 1)));
/** Swap the whole collection for the one in a checked backup: all of it or none of it. */
export const replaceAll = (playlists: Playlist[], entries: Entry[], videos: PastedVideo[]): Promise<void> => change((s) => {
  for (const t of ['playlists', 'entries', 'videos'] as const) for (const k of [...s[t].keys()]) s.drop(t, k);
  for (const { count: _c, ...p } of playlists) s.put('playlists', p.id, { ...p, deletedAt: null });
  for (const e of entries) s.put('entries', e.id, { ...e, deletedAt: null });
  const at = now();
  for (const v of videos) { const key = `${v.releaseId}:${v.trackKey}`; s.put('videos', key, { key, ...v, updatedAt: at }); }
});
