/** Everything I make or fetch stays in this browser, in one IndexedDB database. Nothing here is ever sent anywhere. */
import { ApiFailure } from './errors';

export type StoreName = 'cache' | 'facts' | 'playlists' | 'entries' | 'videos' | 'backups';
const NAME = 'world-crate';
let opening: Promise<IDBDatabase> | null = null;

export const done = <T>(r: IDBRequest<T>): Promise<T> => new Promise((ok, no) => { r.onsuccess = () => ok(r.result); r.onerror = () => no(r.error); });
const refused = (e: unknown): ApiFailure => new ApiFailure('storage', (e as Error | null)?.name === 'QuotaExceededError'
  ? 'This browser has no room left for the site, so that was not saved.' : 'This browser does not let the site save anything. Private windows and blocked site data do that.');

function open(): Promise<IDBDatabase> {
  return (opening ??= new Promise<IDBDatabase>((ok, no) => {
    const r = indexedDB.open(NAME, 1);
    r.onupgradeneeded = () => {
      const db = r.result, cache = db.createObjectStore('cache', { keyPath: 'key' });
      cache.createIndex('scope', ['kind', 'scope']); cache.createIndex('at', 'at');
      db.createObjectStore('facts', { keyPath: 'key' }); db.createObjectStore('playlists', { keyPath: 'id' }); db.createObjectStore('entries', { keyPath: 'id' });
      db.createObjectStore('videos', { keyPath: 'key' }); db.createObjectStore('backups', { keyPath: 'name' });
    };
    r.onsuccess = () => { const db = r.result; db.onclose = db.onversionchange = () => { db.close(); opening = null; }; ok(db); };
    r.onerror = () => no(r.error); r.onblocked = () => no(new Error('blocked'));
  }).catch((e: unknown) => { opening = null; throw refused(e); }));
}

/** Runs `fn` in one transaction: all of it is kept, or none of it. Inside, wait only for requests to this database. */
export async function tx<T>(stores: StoreName[], mode: IDBTransactionMode, fn: (at: (s: StoreName) => IDBObjectStore) => Promise<T> | T): Promise<T> {
  const db = await open(), t = db.transaction(stores, mode);
  const kept = new Promise<void>((ok, no) => { t.oncomplete = () => ok(); t.onabort = () => no(t.error); });
  kept.catch(() => {}); // told below
  let out: T;
  try { out = await fn((s) => t.objectStore(s)); } catch (e) { try { t.abort(); } catch { /* already over */ } throw e instanceof ApiFailure ? e : refused(e); }
  try { await kept; } catch (e) { throw refused(e); }
  return out;
}
