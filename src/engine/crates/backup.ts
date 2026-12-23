import type { Backup } from '@shared/types';
import { done, tx } from '../db';
import { allEntries, listPlaylists, pastedVideos, replaceAll } from './store';

const KEEP_DAILY = 14;
type Kept = { name: string; backup: Backup };
export async function makeBackup(): Promise<Backup> {
  const [playlists, entries, videos] = [await listPlaylists(), await allEntries(), await pastedVideos()];
  return { app: 'world-crate', version: 1, exportedAt: new Date().toISOString(), playlists, entries, videos };
}
const pad = (n: number): string => String(n).padStart(2, '0');
export const day = (d = new Date()): string => `${d.getFullYear()}-${pad(d.getMonth() + 1)}-${pad(d.getDate())}`;

/** One copy per day inside the browser, newest 14 kept. An empty collection is never copied, so it cannot push out good ones. */
export async function dailyBackup(d = new Date()): Promise<string | null> {
  const name = `daily-${day(d)}`;
  if (await tx(['backups'], 'readonly', (at) => done(at('backups').getKey(name)))) return null;
  const backup = await makeBackup();
  if (!backup.playlists.length && !backup.videos.length) return null;
  await tx(['backups'], 'readwrite', async (at) => {
    const s = at('backups');
    s.put({ name, backup } satisfies Kept);
    for (const k of (await done(s.getAllKeys())).map(String).filter((k) => k.startsWith('daily-')).sort().reverse().slice(KEEP_DAILY)) s.delete(k);
  });
  return name;
}
/** The copies in this browser, newest first. */
export type Copy = { name: string; savedAt: string; crates: number; records: number };
export const keptCopies = async (): Promise<Copy[]> => (await tx(['backups'], 'readonly', (at) => done<Kept[]>(at('backups').getAll())))
  .map(({ name, backup: b }) => ({ name, savedAt: b.exportedAt, crates: b.playlists.length, records: b.entries.length })).sort((a, b) => (a.savedAt < b.savedAt ? 1 : -1));
export const keptCopy = async (name: string): Promise<Backup | null> => (await tx(['backups'], 'readonly', (at) => done<Kept | undefined>(at('backups').get(name))))?.backup ?? null;

/** `b` is already checked. What I had is kept first, and `undo` brings it back. */
export async function restore(b: Backup): Promise<{ playlists: number; entries: number; undo: () => Promise<void> }> {
  const before = await makeBackup();
  await tx(['backups'], 'readwrite', (at) => { at('backups').put({ name: 'before-restore', backup: before } satisfies Kept); });
  await replaceAll(b.playlists, b.entries, b.videos);
  return { playlists: b.playlists.length, entries: b.entries.length, undo: () => replaceAll(before.playlists, before.entries, before.videos) };
}
