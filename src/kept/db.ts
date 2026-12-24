/** What I save stays in this browser, in one IndexedDB database. Nothing here is ever sent anywhere. */
import { fromOldRows } from './old';

export type StoreName = 'crates' | 'kept' | 'meta' | 'backups';
const NAME = 'world-crate';
let opening: Promise<IDBDatabase> | null = null;

export const done = <T>(r: IDBRequest<T>): Promise<T> => new Promise((ok, no) => { r.onsuccess = () => ok(r.result); r.onerror = () => no(r.error); });
const refused = (e: unknown): Error => new Error((e as Error | null)?.name === 'QuotaExceededError'
  ? 'This browser has no room left for the site, so that was not saved.' : 'This browser does not let the site save anything. Private windows do that.');

function open(): Promise<IDBDatabase> {
  return (opening ??= new Promise<IDBDatabase>((ok, no) => {
    const r = indexedDB.open(NAME, 2);
    r.onupgradeneeded = (e) => {
      const db = r.result, t = r.transaction!;
      for (const old of ['cache', 'facts']) if (db.objectStoreNames.contains(old)) db.deleteObjectStore(old); // answers of services the site no longer asks
      const crates = db.createObjectStore('crates', { keyPath: 'id' }), kept = db.createObjectStore('kept', { keyPath: 'id' }); db.createObjectStore('meta', { keyPath: 'key' });
      if (!db.objectStoreNames.contains('backups')) db.createObjectStore('backups', { keyPath: 'name' });
      // Crates from the first version come along. The old tables stay where they are, untouched.
      if (e.oldVersion === 1 && db.objectStoreNames.contains('playlists')) void (async () => {
        const [playlists, entries] = await Promise.all([done(t.objectStore('playlists').getAll()), done(t.objectStore('entries').getAll())]), mine = fromOldRows(playlists, entries);
        mine.crates.forEach((c) => crates.put(c)); mine.kept.forEach((k) => kept.put(k));
      })();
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
  try { out = await fn((s) => t.objectStore(s)); } catch (e) { try { t.abort(); } catch { /* already over */ } throw refused(e); }
  try { await kept; } catch (e) { throw refused(e); }
  return out;
}
/** For tests. */
export const _close = async (): Promise<void> => { (await opening)?.close(); opening = null; };
