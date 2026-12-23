import { mkdirSync } from 'node:fs';
import { resolve } from 'node:path';
import { DatabaseSync } from 'node:sqlite';

/** data/ holds everything personal: cache, images, playlists, backups. Never committed. */
export const DATA_DIR = resolve(process.env.WORLD_CRATE_DATA ?? 'data');
mkdirSync(DATA_DIR, { recursive: true });

export const db = new DatabaseSync(resolve(DATA_DIR, 'world-crate.db'));
db.exec('PRAGMA journal_mode = WAL; PRAGMA synchronous = NORMAL; PRAGMA foreign_keys = ON; PRAGMA busy_timeout = 4000;');
db.exec('CREATE TABLE IF NOT EXISTS migrations (name TEXT PRIMARY KEY, at TEXT NOT NULL)');

/** Run once per name, inside a transaction. Each agent prefixes names with its area: "music:1", "playlists:1". */
export function migrate(name: string, sql: string): void {
  if (db.prepare('SELECT 1 FROM migrations WHERE name = ?').get(name)) return;
  tx(() => { db.exec(sql); db.prepare('INSERT INTO migrations VALUES (?, ?)').run(name, new Date().toISOString()); });
}
export function tx<T>(fn: () => T): T {
  db.exec('BEGIN IMMEDIATE');
  try { const v = fn(); db.exec('COMMIT'); return v; } catch (e) { db.exec('ROLLBACK'); throw e; }
}
