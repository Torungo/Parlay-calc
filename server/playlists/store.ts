/** Playlists and entries on SQLite. All ordering, soft delete and undo rules live here. */
import { randomUUID } from 'node:crypto';
import type { Entry, EntryPatch, EntryQuery, Playlist, Video } from '../../shared/types';
import { db, migrate, tx } from '../lib/db';
import { HttpError } from '../lib/http';
import { matches } from './search';
import { bad, type EntryFields } from './validate';

migrate('playlists:1', `
  CREATE TABLE playlists (
    id TEXT PRIMARY KEY, name TEXT NOT NULL, type TEXT NOT NULL, color TEXT NOT NULL, label TEXT NOT NULL,
    position REAL NOT NULL, created_at TEXT NOT NULL, updated_at TEXT NOT NULL, deleted_at TEXT
  );
  CREATE TABLE entries (
    id TEXT PRIMARY KEY, playlist_id TEXT NOT NULL REFERENCES playlists(id) ON DELETE CASCADE,
    position REAL NOT NULL, added_at TEXT NOT NULL, release_id INTEGER NOT NULL, track_key TEXT,
    release TEXT NOT NULL, track TEXT, video TEXT, note TEXT NOT NULL, markers TEXT NOT NULL,
    bpm REAL, musical_key TEXT, tags TEXT NOT NULL, status TEXT NOT NULL, deleted_at TEXT
  );
  CREATE INDEX entries_by_playlist ON entries (playlist_id, position);
  CREATE INDEX entries_by_release ON entries (release_id);
  CREATE TABLE IF NOT EXISTS videos (
    release_id INTEGER, track_key TEXT, youtube_id TEXT, title TEXT, seconds INTEGER, updated_at TEXT, PRIMARY KEY (release_id, track_key)
  );
`);

const KEEP_DELETED_DAYS = 30;
/** Rows deleted more than 30 days ago are gone for good. */
export const purge = (now = Date.now()): void => {
  const cut = new Date(now - KEEP_DELETED_DAYS * 86_400_000).toISOString();
  tx(() => {
    db.prepare('DELETE FROM entries WHERE deleted_at < ?').run(cut);
    db.prepare('DELETE FROM playlists WHERE deleted_at < ?').run(cut); // its entries go with it
  });
};

// ---------- Pasted videos (table shared with server/music) ----------
const COLUMNS = ['release_id', 'track_key', 'youtube_id', 'title', 'seconds', 'updated_at'];
let warned = false;
/** The table belongs to server/music. If its shape ever changes, playlists keep working without pasted videos. */
export const videosUsable = (): boolean => {
  const have = new Set(db.prepare('PRAGMA table_info(videos)').all().map((c) => String(c.name)));
  const ok = COLUMNS.every((c) => have.has(c));
  if (!ok && !warned) { warned = true; console.warn('[playlists] The videos table has a different shape, so pasted videos are left out of playlists and backups.'); }
  return ok;
};
export type PastedVideo = { releaseId: number; trackKey: string; video: Video };
export const pastedVideos = (): PastedVideo[] => (videosUsable()
  ? db.prepare('SELECT * FROM videos ORDER BY release_id, track_key').all().flatMap((r) => (typeof r.youtube_id === 'string' && /^[\w-]{11}$/.test(r.youtube_id)
    ? [{ releaseId: Number(r.release_id), trackKey: String(r.track_key), video: { youtubeId: r.youtube_id, title: String(r.title ?? ''), seconds: r.seconds === null ? null : Number(r.seconds) } }] : []))
  : []);
const pastedIndex = (): Map<string, Video> => new Map(pastedVideos().map((v) => [`${v.releaseId}:${v.trackKey}`, v.video]));

// ---------- Rows ----------
type Row = Record<string, string | number | null>;
const all = (sql: string, ...p: (string | number | null)[]): Row[] => db.prepare(sql).all(...p) as Row[];
const one = (sql: string, ...p: (string | number | null)[]): Row | undefined => db.prepare(sql).get(...p) as Row | undefined;
const now = (): string => new Date().toISOString();
const json = (v: unknown): string | null => (v === null ? null : JSON.stringify(v));

const LIVE = `SELECT p.*, (SELECT COUNT(*) FROM entries e WHERE e.playlist_id = p.id AND e.deleted_at IS NULL) AS count FROM playlists p WHERE p.deleted_at IS NULL`;
const toPlaylist = (r: Row): Playlist => ({
  id: String(r.id), name: String(r.name), type: r.type as Playlist['type'], color: String(r.color), label: String(r.label),
  position: Number(r.position), count: Number(r.count), createdAt: String(r.created_at), updatedAt: String(r.updated_at),
});
const toEntry = (r: Row): Entry => ({
  id: String(r.id), playlistId: String(r.playlist_id), position: Number(r.position), addedAt: String(r.added_at),
  release: JSON.parse(String(r.release)), track: r.track === null ? null : JSON.parse(String(r.track)), video: r.video === null ? null : JSON.parse(String(r.video)),
  note: String(r.note), markers: JSON.parse(String(r.markers)), bpm: r.bpm === null ? null : Number(r.bpm), musicalKey: r.musical_key === null ? null : String(r.musical_key),
  tags: JSON.parse(String(r.tags)), status: r.status as Entry['status'],
});
/** A link I pasted for this track wins over the one stored with the entry, the same as on the record itself. */
const withPasted = (list: Entry[]): Entry[] => {
  if (!list.length) return list;
  const pasted = pastedIndex();
  return pasted.size ? list.map((e) => { const v = pasted.get(`${e.release.id}:${e.track?.key ?? '*'}`); return v ? { ...e, video: v } : e; }) : list;
};
const ORDER = 'ORDER BY p.position, p.created_at, p.id, e.position, e.added_at, e.id';
const JOIN = 'SELECT e.* FROM entries e JOIN playlists p ON p.id = e.playlist_id WHERE e.deleted_at IS NULL AND p.deleted_at IS NULL';

const insertPlaylist = (p: Omit<Playlist, 'count'>): void => {
  db.prepare('INSERT INTO playlists (id, name, type, color, label, position, created_at, updated_at) VALUES (?,?,?,?,?,?,?,?)').run(p.id, p.name, p.type, p.color, p.label, p.position, p.createdAt, p.updatedAt);
};
const insertEntry = (e: Entry): void => {
  db.prepare('INSERT INTO entries (id, playlist_id, position, added_at, release_id, track_key, release, track, video, note, markers, bpm, musical_key, tags, status) VALUES (?,?,?,?,?,?,?,?,?,?,?,?,?,?,?)')
    .run(e.id, e.playlistId, e.position, e.addedAt, e.release.id, e.track?.key ?? null, JSON.stringify(e.release), json(e.track), json(e.video), e.note, JSON.stringify(e.markers), e.bpm, e.musicalKey, JSON.stringify(e.tags), e.status);
};
const touch = (playlistId: string): void => { db.prepare('UPDATE playlists SET updated_at = ? WHERE id = ?').run(now(), playlistId); };

/**
 * New order for the live rows. Deleted rows stay right behind the row they used to follow, so undo puts them back in place.
 * Ids that are missing from the request (added a moment ago in another tab) keep their order at the end.
 */
const reorder = (table: 'playlists' | 'entries', rows: Row[], ids: string[]): void => {
  const live = new Set(rows.filter((r) => r.deleted_at === null).map((r) => String(r.id)));
  for (const id of ids) if (!live.has(id)) throw bad('The order lists something that is not here. Reload and try again.');
  const behind = new Map<string, string[]>([['', []]]);
  let last = '';
  for (const r of rows) { const id = String(r.id); if (live.has(id)) { last = id; behind.set(id, []); } else behind.get(last)!.push(id); }
  const wanted = [...ids, ...[...live].filter((id) => !ids.includes(id))];
  const set = db.prepare(`UPDATE ${table} SET position = ? WHERE id = ?`);
  [...behind.get('')!, ...wanted.flatMap((id) => [id, ...behind.get(id)!])].forEach((id, i) => set.run(i, id));
};
const allPlaylistRows = (): Row[] => all('SELECT id, deleted_at FROM playlists ORDER BY position, created_at, id');
const entryRows = (playlistId: string): Row[] => all('SELECT id, deleted_at FROM entries WHERE playlist_id = ? ORDER BY position, added_at, id', playlistId);

// ---------- Playlists ----------
export const listPlaylists = (): Playlist[] => all(`${LIVE} ORDER BY p.position, p.created_at, p.id`).map(toPlaylist);
export const getPlaylist = (id: string): Playlist => {
  const r = one(`${LIVE} AND p.id = ?`, id);
  if (!r) throw new HttpError(404, 'not_found', 'That crate does not exist.');
  return toPlaylist(r);
};
export const createPlaylist = (p: Pick<Playlist, 'name' | 'type' | 'color' | 'label'>): Playlist => tx(() => {
  const id = randomUUID(), at = now(), top = Number(one('SELECT MAX(position) AS m FROM playlists')?.m ?? -1);
  insertPlaylist({ id, ...p, position: top + 1, createdAt: at, updatedAt: at });
  return getPlaylist(id);
});
export const updatePlaylist = (id: string, p: Partial<Pick<Playlist, 'name' | 'type' | 'color' | 'label'>>): Playlist => tx(() => {
  const next = { ...getPlaylist(id), ...p };
  db.prepare('UPDATE playlists SET name = ?, type = ?, color = ?, label = ?, updated_at = ? WHERE id = ?').run(next.name, next.type, next.color, next.label, now(), id);
  return getPlaylist(id);
});
const playlistExists = (id: string): Row => {
  const r = one('SELECT * FROM playlists WHERE id = ?', id);
  if (!r) throw new HttpError(404, 'not_found', 'That crate does not exist.');
  return r;
};
export const deletePlaylist = (id: string): void => tx(() => {
  if (playlistExists(id).deleted_at === null) db.prepare('UPDATE playlists SET deleted_at = ? WHERE id = ?').run(now(), id);
});
/** Entries were never touched, so they come back as they were, in the same order. */
export const restorePlaylist = (id: string): Playlist => tx(() => {
  playlistExists(id);
  db.prepare('UPDATE playlists SET deleted_at = NULL WHERE id = ?').run(id);
  return getPlaylist(id);
});
export const duplicatePlaylist = (id: string): Playlist => tx(() => {
  const from = getPlaylist(id), copy = randomUUID(), at = now();
  const taken = new Set(listPlaylists().map((p) => p.name));
  let name = '', n = 1;
  do { const tail = n === 1 ? ' copy' : ` copy ${n}`; name = from.name.slice(0, 80 - tail.length) + tail; n++; } while (taken.has(name));
  insertPlaylist({ ...from, id: copy, name, position: from.position, createdAt: at, updatedAt: at });
  rawEntries(id).forEach((e, i) => insertEntry({ ...e, id: randomUUID(), playlistId: copy, position: i, markers: e.markers.map((m) => ({ ...m, id: randomUUID() })) }));
  const order = listPlaylists().map((p) => p.id).filter((x) => x !== copy);
  order.splice(order.indexOf(id) + 1, 0, copy);
  reorder('playlists', allPlaylistRows(), order);
  return getPlaylist(copy);
});
export const orderPlaylists = (ids: string[]): void => tx(() => reorder('playlists', allPlaylistRows(), ids));

// ---------- Entries ----------
const rawEntries = (playlistId: string): Entry[] => all(`${JOIN} AND e.playlist_id = ? ${ORDER}`, playlistId).map(toEntry);
/** Every live entry exactly as stored, in shelf order. For backups. */
export const allEntries = (): Entry[] => all(`${JOIN} ${ORDER}`).map(toEntry);
export const listEntries = (playlistId: string): Entry[] => { getPlaylist(playlistId); return withPasted(rawEntries(playlistId)); };
export const getEntry = (id: string): Entry => {
  const r = one(`${JOIN} AND e.id = ?`, id);
  if (!r) throw new HttpError(404, 'not_found', 'That record is not in any crate.');
  return withPasted([toEntry(r)])[0];
};
/** The live entry for the same record and the same track (or both the whole record). */
const twin = (playlistId: string, releaseId: number, trackKey: string | null, not = ''): Entry | null => {
  const r = one('SELECT * FROM entries WHERE playlist_id = ? AND release_id = ? AND track_key IS ? AND id <> ? AND deleted_at IS NULL ORDER BY position LIMIT 1', playlistId, releaseId, trackKey, not);
  return r ? toEntry(r) : null;
};
const end = (playlistId: string): number => Number(one('SELECT MAX(position) AS m FROM entries WHERE playlist_id = ?', playlistId)?.m ?? -1) + 1;

/** `existing` is true when the same record and track were already there: nothing is written and that entry comes back. */
export const addEntry = (playlistId: string, e: EntryFields): { entry: Entry; existing: boolean } => tx(() => {
  getPlaylist(playlistId);
  const there = twin(playlistId, e.release.id, e.track?.key ?? null);
  if (there) return { entry: getEntry(there.id), existing: true };
  const id = randomUUID();
  insertEntry({ id, playlistId, position: end(playlistId), addedAt: now(), ...e });
  touch(playlistId);
  return { entry: getEntry(id), existing: false };
});
export const updateEntry = (id: string, p: EntryPatch): Entry => tx(() => {
  getEntry(id); // 404 when it or its crate is gone
  const e = toEntry(one('SELECT * FROM entries WHERE id = ?', id)!);
  const next = { ...e, ...p };
  if (next.playlistId !== e.playlistId) {
    const to = getPlaylist(next.playlistId);
    if (twin(to.id, e.release.id, e.track?.key ?? null, id)) throw bad(`It is already in ${to.name}.`);
    next.position = end(to.id);
    touch(e.playlistId);
  }
  db.prepare('UPDATE entries SET playlist_id = ?, position = ?, video = ?, note = ?, markers = ?, bpm = ?, musical_key = ?, tags = ?, status = ? WHERE id = ?')
    .run(next.playlistId, next.position, json(next.video), next.note, JSON.stringify(next.markers), next.bpm, next.musicalKey, JSON.stringify(next.tags), next.status, id);
  touch(next.playlistId);
  return getEntry(id);
});
const entryExists = (id: string): Row => {
  const r = one('SELECT * FROM entries WHERE id = ?', id);
  if (!r) throw new HttpError(404, 'not_found', 'That record is not in any crate.');
  return r;
};
export const deleteEntry = (id: string): void => tx(() => {
  const r = entryExists(id);
  if (r.deleted_at !== null) return;
  db.prepare('UPDATE entries SET deleted_at = ? WHERE id = ?').run(now(), id);
  touch(String(r.playlist_id));
});
const untouched = (e: Entry): boolean => !e.note && !e.markers.length && e.bpm === null && !e.musicalKey && !e.tags.length && e.status === 'to-chop';
/** Undo never fails and never loses work: if the record was saved again meanwhile, the plain new copy steps aside for the old one. */
export const restoreEntry = (id: string): Entry => tx(() => {
  const r = entryExists(id), playlistId = String(r.playlist_id);
  getPlaylist(playlistId);
  if (r.deleted_at !== null) {
    const again = twin(playlistId, Number(r.release_id), r.track_key as string | null, id);
    if (again && untouched(again)) db.prepare('UPDATE entries SET deleted_at = ? WHERE id = ?').run(now(), again.id);
    db.prepare('UPDATE entries SET deleted_at = NULL WHERE id = ?').run(id);
    touch(playlistId);
  }
  return getEntry(id);
});
export const orderEntries = (playlistId: string, ids: string[]): void => tx(() => {
  getPlaylist(playlistId);
  reorder('entries', entryRows(playlistId), ids);
  touch(playlistId);
});
export const searchEntries = (q: EntryQuery): Entry[] => {
  if (q.playlistId) getPlaylist(q.playlistId);
  const type = new Map(listPlaylists().map((p) => [p.id, p.type]));
  return withPasted(allEntries().filter((e) => matches(e, type.get(e.playlistId)!, q)));
};

/** Swap the whole collection for the one in a checked backup. One transaction: all of it or none of it. */
export const replaceAll = (playlists: Playlist[], entries: Entry[], videos: PastedVideo[]): { videosRestored: boolean } => tx(() => {
  db.exec('DELETE FROM entries; DELETE FROM playlists;');
  playlists.forEach(insertPlaylist);
  entries.forEach(insertEntry);
  if (!videosUsable()) return { videosRestored: false };
  db.exec('DELETE FROM videos');
  const add = db.prepare('INSERT INTO videos (release_id, track_key, youtube_id, title, seconds, updated_at) VALUES (?,?,?,?,?,?)'), at = now();
  for (const v of videos) add.run(v.releaseId, v.trackKey, v.video.youtubeId, v.video.title, v.video.seconds, at);
  return { videosRestored: true };
});
