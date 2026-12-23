import { mkdirSync, readdirSync, renameSync, rmSync, writeFileSync, existsSync } from 'node:fs';
import { join } from 'node:path';
import type { Backup } from '../../shared/types';
import { DATA_DIR } from '../lib/db';
import { HttpError } from '../lib/http';
import { allEntries, listPlaylists, pastedVideos, replaceAll } from './store';

export const BACKUP_DIR = join(DATA_DIR, 'backups');
const KEEP_DAILY = 14;

export const makeBackup = (): Backup => ({ app: 'world-crate', version: 1, exportedAt: new Date().toISOString(), playlists: listPlaylists(), entries: allEntries(), videos: pastedVideos() });

/** Written next to its final name first, so a crash never leaves half a backup. */
const write = (name: string, b: Backup): string => {
  mkdirSync(BACKUP_DIR, { recursive: true });
  const path = join(BACKUP_DIR, name), part = `${path}.part`;
  writeFileSync(part, JSON.stringify(b, null, 1), 'utf8');
  renameSync(part, path);
  return path;
};
const pad = (n: number): string => String(n).padStart(2, '0');
export const day = (d = new Date()): string => `${d.getFullYear()}-${pad(d.getMonth() + 1)}-${pad(d.getDate())}`;

/** One file per day, newest 14 kept. An empty collection is never written, so it cannot push out good backups. */
export const dailyBackup = (d = new Date()): string | null => {
  const name = `daily-${day(d)}.json`;
  if (existsSync(join(BACKUP_DIR, name))) return null;
  const b = makeBackup();
  if (!b.playlists.length && !b.videos.length) return null;
  const path = write(name, b);
  const old = readdirSync(BACKUP_DIR).filter((f) => /^daily-\d{4}-\d\d-\d\d\.json$/.test(f)).sort().reverse().slice(KEEP_DAILY);
  for (const f of old) rmSync(join(BACKUP_DIR, f), { force: true });
  return path;
};
export const startDailyBackup = (): void => {
  const run = (): void => { try { dailyBackup(); } catch (e) { console.warn('[playlists] The daily backup could not be written:', (e as Error).message); } };
  run();
  setInterval(run, 60 * 60_000).unref();
};

/** `b` is already checked. Safety copy first, then everything in one transaction. */
export const restore = (b: Backup): { playlists: number; entries: number; safetyBackup: string; notice?: string } => {
  let safetyBackup: string;
  try {
    const d = new Date(), stem = `before-restore-${day(d)}-${pad(d.getHours())}${pad(d.getMinutes())}${pad(d.getSeconds())}`;
    let name = `${stem}.json`;
    for (let n = 2; existsSync(join(BACKUP_DIR, name)); n++) name = `${stem}-${n}.json`;
    safetyBackup = write(name, makeBackup());
  } catch { throw new HttpError(502, 'upstream', 'The safety backup could not be written, so nothing was changed. Is the disk full?'); }
  const { videosRestored } = replaceAll(b.playlists, b.entries, b.videos);
  return { playlists: b.playlists.length, entries: b.entries.length, safetyBackup, ...(!videosRestored && b.videos.length ? { notice: 'Videos you attached by hand could not be restored.' } : {}) };
};
