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

// 2: answers counted before the year range and country checks were strict, and cards that read a missing owner count as 0.
migrate('music:2', "DELETE FROM music_totals; DELETE FROM music_meta; DELETE FROM music_cache WHERE kind IN ('search', 'crate');");

const DAY = 86_400_000;
export const TTL = { search: 14 * DAY, release: 60 * DAY, musicbrainz: 60 * DAY, meta: 30 * DAY };
db.prepare('DELETE FROM music_cache WHERE at < ?').run(Date.now() - 180 * DAY);

/** Keep the cache under `max` bytes by dropping the oldest answers. SQLite reuses the freed space. */
export const MAX_CACHE = 300 * 1024 * 1024;
export function pruneCache(max = MAX_CACHE): void {
  const { n } = db.prepare('SELECT COALESCE(SUM(LENGTH(body)), 0) AS n FROM music_cache').get() as { n: number };
  if (n <= max) return;
  let over = n - max * 0.8, last: number | null = null;
  for (const r of db.prepare('SELECT at, LENGTH(body) AS size FROM music_cache ORDER BY at').iterate() as Iterable<{ at: number; size: number }>) { last = r.at; over -= r.size; if (over <= 0) break; }
  if (last !== null) db.prepare('DELETE FROM music_cache WHERE at <= ?').run(last);
}
pruneCache();
let puts = 0;

/** Travels with one user action: who is asking, whether they still care, and what it cost. */
export type Ctx = { priority: Priority; signal?: AbortSignal; /** requests that really went out */ network: number; /** something old was used because the service failed */ stale: boolean; /** when the oldest of it was saved */ staleAt?: number; fresh?: boolean };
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
  if (++puts % 200 === 0) pruneCache();
  putRow.run(key, kind, scope, Date.now(), gzipSync(JSON.stringify(value), { level: 5 }));
}
const savedAt = (key: string): number => (getRow.get(key) as { at: number } | undefined)?.at ?? Date.now();
/** One sentence for anything shown from an old copy, or null. */
export const staleNotice = (ctx: Ctx, service = 'Discogs'): string | null =>
  (ctx.stale ? `${service} did not answer, so this is a copy saved on ${new Date(ctx.staleAt ?? Date.now()).toLocaleDateString('en-GB', { day: 'numeric', month: 'long', year: 'numeric' })}.` : null);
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
    ctx.network--;
    if (!isOutage(e) || ctx.fresh) throw e;
    const old = peek<T>(key);
    if (old === null) throw e;
    ctx.stale = true; ctx.staleAt = Math.min(ctx.staleAt ?? Infinity, savedAt(key));
    return old;
  }
}

// ---- totals: how many records a search has ----
export type Total = { total: number; /** false when near-miss records were counted too */ exact: boolean; /** every single record was seen, so no doubt is left */ whole: boolean };
const getTotal = db.prepare('SELECT total, exact, at FROM music_totals WHERE family = ?');
const putTotal = db.prepare('INSERT INTO music_totals VALUES (?, ?, ?, ?) ON CONFLICT(family) DO UPDATE SET total = excluded.total, exact = excluded.exact, at = excluded.at');
export function peekTotal(family: string, ttl = TTL.search): Total | null {
  const r = getTotal.get(family) as { total: number; exact: number; at: number } | undefined;
  return r && Date.now() - r.at <= ttl ? { total: r.total, exact: r.exact > 0, whole: r.exact === 2 } : null;
}
export const saveTotal = (family: string, t: Total): void => { putTotal.run(family, t.total, t.whole ? 2 : t.exact ? 1 : 0, Date.now()); };
export const forgetTotals = (): void => { db.exec('DELETE FROM music_totals'); };

// ---- small facts learned about the services ----
const getMeta = db.prepare('SELECT value, at FROM music_meta WHERE key = ?');
const putMeta = db.prepare('INSERT INTO music_meta VALUES (?, ?, ?) ON CONFLICT(key) DO UPDATE SET value = excluded.value, at = excluded.at');
export function meta(key: string): boolean | null {
  const r = getMeta.get(key) as { value: string; at: number } | undefined;
  // "It works" is remembered for a month. "It does not" is asked again the next day.
  return r && Date.now() - r.at <= (r.value === 'yes' ? TTL.meta : DAY) ? r.value === 'yes' : null;
}
export const saveMeta = (key: string, v: boolean): void => { putMeta.run(key, v ? 'yes' : 'no', Date.now()); };

// ---- requests sent in the last minute, so a restart does not start a second full minute ----
let sent: number[] = [];
export function rememberSend(): void {
  const now = Date.now();
  sent = [...sent.filter((t) => t > now - 60_000 && t <= now), now];
  putMeta.run('sent', JSON.stringify(sent), now);
}
/** How long ago each was, in ms. A time in the future means the clock was set back: count it as just now, which costs a minute at most. */
export function recentSends(now = Date.now()): number[] {
  try {
    const v = JSON.parse((getMeta.get('sent') as { value: string } | undefined)?.value ?? '[]') as unknown;
    const ages = Array.isArray(v) ? v.filter((t): t is number => typeof t === 'number' && Number.isFinite(t)).slice(-60).map((t) => Math.max(0, now - t)).filter((a) => a < 60_000) : [];
    sent = ages.map((a) => now - a);
    return ages;
  } catch { return []; }
}
