/** Everything the screens can ask for. It all runs in this browser: there is no server behind this site. */
import { byId, type Country } from '@shared/countries';
import type { Backup, CountryId, Counts, Crate, Entry, EntryPatch, EntryQuery, Filters, NewEntry, Playlist, ReleaseCard, ReleaseDetail, Status, Video } from '@shared/types';
import { anywhere, randomRecord } from './anywhere';
import { digArtists, digProgress } from './artists';
import { cached, newCtx, prune, ready, staleNotice, TTL } from './cache';
import { counts, lookingAt } from './counts';
import { type Copy, dailyBackup, day, keptCopies, keptCopy, makeBackup, restore } from './crates/backup';
import { toCsv } from './crates/csv';
import * as crates from './crates/store';
import * as check from './crates/validate';
import { digReleased } from './dig';
import { parseRelease } from './discogs';
import { ApiFailure } from './errors';
import { INTERACTIVE } from './queue';
import { connect, discogs, discogsQueue, disconnect, requireToken, status } from './upstream';
import { clearVideo, pastedFor, setVideo } from './videos';

export { ApiFailure };
const here = (id: CountryId): Country => { const c = Object.hasOwn(byId, id) ? byId[id] : null; if (!c) throw new ApiFailure('bad_request', 'That country is not on the map.'); return c; };

/** Once per visit, when nothing else is going on. */
export function housekeeping(): void {
  const run = () => { void prune().catch(() => {}); void crates.purge().then(() => dailyBackup()).catch(() => {}); };
  if (typeof requestIdleCallback === 'function') requestIdleCallback(run, { timeout: 8_000 }); else setTimeout(run, 4_000);
}

/** Hands me a file. */
function save(name: string, type: string, text: string): void {
  const url = URL.createObjectURL(new Blob([text], { type: `${type};charset=utf-8` })), a = document.createElement('a');
  a.href = url; a.download = name.replace(/[\\/:*?"<>|]+/g, ' ').replace(/\s+/g, ' ').trim();
  document.body.append(a); a.click(); a.remove();
  setTimeout(() => URL.revokeObjectURL(url), 30_000);
}

export const api = {
  status: async (): Promise<Status> => status(),
  /** Try a token, and keep it in this browser if Discogs accepts it. */
  connect: (token: string): Promise<Status> => connect(token),
  disconnect: async (): Promise<Status> => disconnect(),

  /** How long Discogs' limit of 60 requests a minute holds up what I just asked for. 0 when it does not. */
  wait: (): number => (discogsQueue.queued ? discogsQueue.waitMs : 0),

  /** seed changes the sample; same seed + filters = same crate from cache. */
  dig: async (country: CountryId, f: Filters, seed: number, signal?: AbortSignal): Promise<Crate> => {
    requireToken();
    const c = here(country);
    await ready();
    lookingAt(c);
    return f.mode === 'artists' ? digArtists(c, f, seed, signal) : digReleased(c, f, seed, newCtx(INTERACTIVE, signal));
  },
  digProgress: async (digId: string): Promise<Crate> => { requireToken(); return digProgress(digId); },
  /** "Dig" button: one random record within filters. country null = anywhere. */
  random: async (country: CountryId | null, f: Filters, signal?: AbortSignal): Promise<{ card: ReleaseCard; countryId: CountryId; notice: string | null }> => { requireToken(); await ready(); return randomRecord(country ? here(country) : null, f, newCtx(INTERACTIVE, signal)); },
  /** "Take me anywhere": random country, genre and decade that really has records. */
  anywhere: async (signal?: AbortSignal): Promise<Crate> => { requireToken(); await ready(); return anywhere(newCtx(INTERACTIVE, signal)); },
  release: async (id: number, signal?: AbortSignal): Promise<ReleaseDetail> => {
    requireToken();
    const ctx = newCtx(INTERACTIVE, signal);
    let raw: unknown;
    try { raw = await cached<unknown>(`release:1:${id}`, 'release', null, TTL.release, ctx, () => discogs(`/releases/${id}`, {}, ctx)); }
    catch (e) { if (e instanceof ApiFailure && e.code === 'not_found') throw new ApiFailure('not_found', 'Discogs no longer has this record.'); throw e; }
    const d = parseRelease(raw, await pastedFor(id), staleNotice(ctx));
    if (!d) throw new ApiFailure('upstream', 'Discogs sent an answer we could not read.');
    return d;
  },
  /** Returns at once with what is known and lets the background queue work on these filters. Ask again every 4s until done === total. */
  counts: async (f: Filters): Promise<Counts> => { await ready(); return counts(f); },
  /** Attach / remove my own YouTube link. trackKey "*" = whole record. `url` may be any YouTube URL or id. */
  setVideo: (releaseId: number, trackKey: string, url: string): Promise<Video> => setVideo(releaseId, trackKey, url),
  clearVideo: (releaseId: number, trackKey: string): Promise<void> => clearVideo(releaseId, trackKey),

  // ---------- My crates ----------
  playlists: (): Promise<Playlist[]> => crates.listPlaylists(),
  createPlaylist: async (p: Pick<Playlist, 'name' | 'type' | 'color' | 'label'>): Promise<Playlist> => crates.createPlaylist(check.newPlaylist(p)),
  updatePlaylist: async (id: string, p: Partial<Pick<Playlist, 'name' | 'type' | 'color' | 'label'>>): Promise<Playlist> => crates.updatePlaylist(id, check.playlistPatch(p)),
  /** Soft delete. restorePlaylist undoes it, entries included. */
  deletePlaylist: (id: string): Promise<void> => crates.deletePlaylist(id),
  restorePlaylist: (id: string): Promise<Playlist> => crates.restorePlaylist(id),
  duplicatePlaylist: (id: string): Promise<Playlist> => crates.duplicatePlaylist(id),
  orderPlaylists: async (ids: string[]): Promise<void> => crates.orderPlaylists(check.ids({ ids })),
  entries: (playlistId: string): Promise<Entry[]> => crates.listEntries(playlistId),
  /** `existing`: that song was already in the crate, so nothing was added. `anyway` adds it all the same, unless it is this very record and track. */
  addEntry: async (playlistId: string, e: NewEntry, anyway = false): Promise<Entry & { existing?: true }> => { const r = await crates.addEntry(playlistId, check.newEntry(e), anyway); return r.existing ? { ...r.entry, existing: true } : r.entry; },
  updateEntry: async (id: string, p: EntryPatch): Promise<Entry> => crates.updateEntry(id, check.entryPatch(p)),
  deleteEntry: (id: string): Promise<void> => crates.deleteEntry(id),
  restoreEntry: (id: string): Promise<Entry> => crates.restoreEntry(id),
  orderEntries: async (playlistId: string, ids: string[]): Promise<void> => crates.orderEntries(playlistId, check.ids({ ids })),
  searchEntries: (q: EntryQuery): Promise<Entry[]> => crates.searchEntries(q),
  saveCsv: async (playlistId?: string): Promise<void> => {
    const all = await crates.listPlaylists(), lists = playlistId ? all.filter((p) => p.id === playlistId) : all;
    save(`World Crate ${playlistId ? `${lists[0]?.name ?? ''} ` : ''}${day()}.csv`, 'text/csv', toCsv(lists, playlistId ? await crates.listEntries(playlistId) : await crates.searchEntries({})));
  },
  saveBackup: async (): Promise<void> => save(`World Crate backup ${day()}.json`, 'application/json', JSON.stringify(await makeBackup(), null, 1)),
  /** Copies this browser made by itself: one per day I opened the site, and one before a restore. */
  keptCopies: (): Promise<Copy[]> => keptCopies(),
  keptCopy: async (name: string): Promise<Backup> => { const b = await keptCopy(name); if (!b) throw new ApiFailure('not_found', 'That copy is gone.'); return b; },
  /** Replaces everything. `undo` puts back what was there. */
  restoreBackup: async (b: unknown): Promise<{ playlists: number; entries: number; undo: () => Promise<void> }> => restore(check.backup(b)),
};
