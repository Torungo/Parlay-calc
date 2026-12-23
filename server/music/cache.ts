/** Disk cache in SQLite. Old rows are kept past their age so the app still works offline; they are only pruned after half a year. */
import { gunzipSync, gzipSync } from 'node:zlib';
import { db, migrate } from '../lib/db';
import { HttpError } from '../lib/http';
import type { Priority } from './queue';

migrate('music:1', `
  CREATE TABLE music_cache (key TEXT PRIMARY KEY, kind TEXT NOT NULL, scope TEXT, at INTEGER NOT NULL, body BLOB NOT NULL);
  CREATE INDEX music_cache_scope ON music_cache(kind, scope, at);
  CREATE TABLE music_totals (family TEXT PRIMARY KEY, total INTEGER NOT NULL, exact INTEGER NOT NULL, at INTEGER NOT NULL);
  CREATE TABLE music_meta (key TEXT PRIMARY KEY, value TEXT NOT NULL, at INTEGER NOT NULL);
  -- Links I pasted. server/playlists reads this table for backups, so both create the same shape.
  CREATE TABLE IF NOT EXISTS videos (
    release_id INTEGER, track_key TEXT, youtube_id TEXT, title TEXT, seconds INTEGER, updated_at TEXT, PRIMARY KEY (release_id, track_key)
  );
`);

const DAY = 86_400_000;
export const TTL = { search: 14 * DAY, release: 60 * DAY, musicbrainz: 60 * DAY, meta: 30 * DAY };
db.prepare('DELETE FROM music_cache WHERE at < ?').run(Date.now() - 180 * DAY);

/** Travels with one user action: who is asking, whether they still care, and what it cost. */
export type Ctx = { priority: Priority; signal?: AbortSignal; /** requests that really went out */ network: number; /** something old was used because the service failed */ stale: boolean; fresh?: boolean };
export const newCtx = (priority: Priority, signal?: AbortSignal): Ctx => ({ priority, signal, network: 0, stale: false });

const getRow = db.prepare('SELECT at, body FROM music_cache WHERE key = ?');
const putRow = db.prepare('INSERT INTO music_cache (key, kind, scope, at, body) VALUES (?, ?, ?, ?, ?) ON CONFLICT(key) DO UPDATE SET at = excluded.at, body = excluded.body');
const scopeRows = db.prepare('SELECT body FROM music_cache WHERE kind = ? AND scope = ? ORDER BY at DESC LIMIT 200');

export type Kind = 'search' | 'release' | 'musicbrainz' | 'artist' | 'crate';
const unpack = (body: unknown): unknown => JSON.parse(gunzipSync(body as Uint8Array).toString('utf8'));

export function peek<T>(key: string, ttl = Infinity): T | null {
  const row = getRow.get(key) as { at: number; body: Uint8Array } | undefined;
  if (!row || Date.now() - row.at > ttl) return null;
  try { return unpack(row.body) as T; } catch { return null; }
}
export function put(key: string, kind: Kind, scope: string | null, value: unknown): void {
  putRow.run(key, kind, scope, Date.now(), gzipSync(JSON.stringify(value), { level: 5 }));
}
export function byScope<T>(kind: Kind, scope: string): T[] {
  return (scopeRows.all(kind, scope) as { body: Uint8Array }[]).flatMap((r) => { try { return [unpack(r.body) as T]; } catch { return []; } });
}
export const isOutage = (e: unknown): e is HttpError => e instanceof HttpError && (e.code === 'offline' || e.code === 'upstream' || e.code === 'rate_limited');

/** Fresh copy if we have one, else the network, else an old copy (and `ctx.stale` says so). */
export async function cached<T>(key: string, kind: Kind, scope: string | null, ttl: number, ctx: Ctx, load: () => Promise<T>): Promise<T> {
  if (!ctx.fresh) { const hit = peek<T>(key, ttl); if (hit !== null) return hit; }
  try {
    ctx.network++;
    const v = await load();
    put(key, kind, scope, v);
    return v;
  } catch (e) {
    if (!isOutage(e) || ctx.fresh) throw e;
    const old = peek<T>(key);
    if (old === null) throw e;
    ctx.stale = true;
    return old;
  }
}

// ---- totals: how many records a search has ----
export type Total = { total: number; /** false when near-miss records were counted too */ exact: boolean };
const getTotal = db.prepare('SELECT total, exact, at FROM music_totals WHERE family = ?');
const putTotal = db.prepare('INSERT INTO music_totals VALUES (?, ?, ?, ?) ON CONFLICT(family) DO UPDATE SET total = excluded.total, exact = excluded.exact, at = excluded.at');
export function peekTotal(family: string, ttl = TTL.search): Total | null {
  const r = getTotal.get(family) as { total: number; exact: number; at: number } | undefined;
  return r && Date.now() - r.at <= ttl ? { total: r.total, exact: r.exact === 1 } : null;
}
export const saveTotal = (family: string, t: Total): void => { putTotal.run(family, t.total, t.exact ? 1 : 0, Date.now()); };
export const forgetTotals = (): void => { db.exec('DELETE FROM music_totals'); };

// ---- small facts learned about the services ----
const getMeta = db.prepare('SELECT value, at FROM music_meta WHERE key = ?');
const putMeta = db.prepare('INSERT INTO music_meta VALUES (?, ?, ?) ON CONFLICT(key) DO UPDATE SET value = excluded.value, at = excluded.at');
export function meta(key: string): boolean | null {
  const r = getMeta.get(key) as { value: string; at: number } | undefined;
  return r && Date.now() - r.at <= TTL.meta ? r.value === 'yes' : null;
}
export const saveMeta = (key: string, v: boolean): void => { putMeta.run(key, v ? 'yes' : 'no', Date.now()); };
