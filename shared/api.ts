/**
 * Typed client for every route. Only the lead edits this file. Server owners implement exactly these.
 * All responses are JSON. Errors are { error: { code, message } } with a matching HTTP status
 * (401 no_token/bad_token, 503 offline, 429 rate_limited, 502 upstream, 404, 400).
 */
import type { ApiError, Backup, CountryId, Counts, Crate, Entry, EntryPatch, EntryQuery, Filters, NewEntry, Playlist, ReleaseCard, ReleaseDetail, Status, Video } from './types';

export class ApiFailure extends Error {
  constructor(public code: ApiError['error']['code'] | 'server_down', message: string) { super(message); }
}
async function call<T>(method: string, url: string, body?: unknown, signal?: AbortSignal): Promise<T> {
  let r: Response;
  try {
    r = await fetch(url, { method, signal, headers: body === undefined ? undefined : { 'content-type': 'application/json' }, body: body === undefined ? undefined : JSON.stringify(body) });
  } catch (e) {
    if ((e as Error).name === 'AbortError') throw e;
    throw new ApiFailure('server_down', 'The local server is not answering. Is the npm start window still open?');
  }
  if (r.status === 204) return undefined as T;
  const j = (await r.json().catch(() => null)) as unknown;
  if (!r.ok) { const e = (j as ApiError | null)?.error; throw new ApiFailure(e?.code ?? 'server_down', e?.message ?? `HTTP ${r.status}`); }
  return j as T;
}
export const filterParams = (f: Filters): URLSearchParams => {
  const p = new URLSearchParams({ mode: f.mode, rarity: String(f.rarity) });
  if (f.genre) p.set('genre', f.genre);
  if (f.style) p.set('style', f.style);
  if (f.decade != null) p.set('decade', String(f.decade));
  return p;
};
const q = (o: Record<string, unknown>) => { const p = new URLSearchParams(); for (const [k, v] of Object.entries(o)) if (v !== undefined && v !== null && v !== '') p.set(k, String(v)); const s = p.toString(); return s ? `?${s}` : ''; };

export const api = {
  // ---- Agent A: server/music ----
  status: () => call<Status>('GET', '/api/status'),
  /** Re-read .env and test the token. */
  recheck: () => call<Status>('POST', '/api/status/recheck'),
  /** seed changes the sample; same seed + filters = same crate from cache. */
  dig: (country: CountryId, f: Filters, seed: number, signal?: AbortSignal) => call<Crate>('GET', `/api/dig?country=${country}&seed=${seed}&${filterParams(f)}`, undefined, signal),
  digProgress: (digId: string, signal?: AbortSignal) => call<Crate>('GET', `/api/dig/${encodeURIComponent(digId)}`, undefined, signal),
  /** "Dig" button: one random record within filters. country null = anywhere. */
  random: (country: CountryId | null, f: Filters, signal?: AbortSignal) => call<{ card: ReleaseCard; countryId: CountryId; notice: string | null }>('GET', `/api/random?${filterParams(f)}${country ? `&country=${country}` : ''}`, undefined, signal),
  /** "Take me anywhere": random country, genre and decade that really has records. */
  anywhere: (signal?: AbortSignal) => call<Crate>('GET', '/api/anywhere', undefined, signal),
  release: (id: number, signal?: AbortSignal) => call<ReleaseDetail>('GET', `/api/release/${id}`, undefined, signal),
  /** Returns at once with what is known and points the background queue at these filters. Poll every 4s until done === total. */
  counts: (f: Filters, signal?: AbortSignal) => call<Counts>('GET', `/api/counts?${filterParams(f)}`, undefined, signal),
  /** Attach / remove my own YouTube link. trackKey "*" = whole record. `url` may be any YouTube URL or id. */
  setVideo: (releaseId: number, trackKey: string, url: string) => call<Video>('PUT', `/api/videos/${releaseId}/${encodeURIComponent(trackKey)}`, { url }),
  clearVideo: (releaseId: number, trackKey: string) => call<void>('DELETE', `/api/videos/${releaseId}/${encodeURIComponent(trackKey)}`),
  // GET /api/img?u=<encoded i.discogs.com url> -> image bytes, cached on disk. Only i.discogs.com / img.discogs.com are allowed.

  // ---- Agent D: server/playlists ----
  playlists: () => call<Playlist[]>('GET', '/api/playlists'),
  createPlaylist: (p: Pick<Playlist, 'name' | 'type' | 'color' | 'label'>) => call<Playlist>('POST', '/api/playlists', p),
  updatePlaylist: (id: string, p: Partial<Pick<Playlist, 'name' | 'type' | 'color' | 'label'>>) => call<Playlist>('PATCH', `/api/playlists/${id}`, p),
  /** Soft delete. restorePlaylist undoes it, entries included. */
  deletePlaylist: (id: string) => call<void>('DELETE', `/api/playlists/${id}`),
  restorePlaylist: (id: string) => call<Playlist>('POST', `/api/playlists/${id}/restore`),
  duplicatePlaylist: (id: string) => call<Playlist>('POST', `/api/playlists/${id}/duplicate`),
  orderPlaylists: (ids: string[]) => call<void>('PUT', '/api/playlists/order', { ids }),
  entries: (playlistId: string) => call<Entry[]>('GET', `/api/playlists/${playlistId}/entries`),
  addEntry: (playlistId: string, e: NewEntry) => call<Entry & { /** it was already in that crate, nothing was added */ existing?: true }>('POST', `/api/playlists/${playlistId}/entries`, e),
  updateEntry: (id: string, p: EntryPatch) => call<Entry>('PATCH', `/api/entries/${id}`, p),
  deleteEntry: (id: string) => call<void>('DELETE', `/api/entries/${id}`),
  restoreEntry: (id: string) => call<Entry>('POST', `/api/entries/${id}/restore`),
  orderEntries: (playlistId: string, ids: string[]) => call<void>('PUT', `/api/playlists/${playlistId}/order`, { ids }),
  searchEntries: (query: EntryQuery, signal?: AbortSignal) => call<Entry[]>('GET', `/api/entries${q(query)}`, undefined, signal),
  csvUrl: (playlistId?: string) => `/api/export.csv${q({ playlist: playlistId })}`, // file download
  backupUrl: () => '/api/backup.json', // file download
  /** Replaces everything, after the server writes an automatic safety backup to data/backups. */
  restoreBackup: (b: Backup) => call<{ playlists: number; entries: number; safetyBackup: string; /** set when pasted videos could not be restored */ notice?: string }>('POST', '/api/restore', b),
};
