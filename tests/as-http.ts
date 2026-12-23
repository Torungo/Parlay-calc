/** The tests were written against addresses. This answers them from the site's own API, so they still say what they check. */
import type { EntryQuery, Filters } from '../shared/types';
import { api, ApiFailure } from '../src/engine/api';
import { toCsv } from '../src/engine/crates/csv';
import { makeBackup } from '../src/engine/crates/backup';
import { listEntries, listPlaylists, searchEntries } from '../src/engine/crates/store';

export type Reply<T> = { status: number; body: T; error?: { code: string; message: string } };
const STATUS: Record<string, number> = { bad_request: 400, no_token: 401, bad_token: 401, not_found: 404, rate_limited: 429, upstream: 502, offline: 503, storage: 507 };

export async function call<T>(method: string, path: string, body?: unknown): Promise<Reply<T>> {
  const u = new URL(path, 'http://x'), g = (k: string) => u.searchParams.get(k), b = body as never, [, a, id = '', sub] = u.pathname.split('/').map(decodeURIComponent);
  const filters = (): Filters => ({ genre: g('genre'), decade: g('decade') ? Number(g('decade')) : null, mode: (g('mode') ?? 'released') as Filters['mode'], rarity: Number(g('rarity') ?? 50) });
  const run = async (): Promise<[number, unknown]> => {
    const ok = async (p: Promise<unknown>, status = 200): Promise<[number, unknown]> => { const v = await p; return v === undefined ? [204, v] : [status, v]; };
    switch (`${method} ${a}${sub ? `/${sub}` : ''}`) {
      case 'GET status': return ok(api.status());
      case 'GET dig': return id ? ok(api.digProgress(id)) : ok(api.dig(g('country') ?? '', filters(), Number(g('seed') ?? 0)));
      case 'GET random': return ok(api.random(g('country'), filters()));
      case 'GET anywhere': return ok(api.anywhere());
      case 'GET counts': return ok(api.counts(filters()));
      case 'GET release': return ok(api.release(Number(id)));
      case `PUT videos/${sub}`: return ok(api.setVideo(Number(id), sub, (b as { url: string }).url));
      case `DELETE videos/${sub}`: return ok(api.clearVideo(Number(id), sub));
      case 'GET playlists': return ok(api.playlists());
      case 'POST playlists': return ok(api.createPlaylist(b), 201);
      case 'PUT playlists': return ok(api.orderPlaylists((b as { ids: string[] }).ids));
      case 'PATCH playlists': return ok(api.updatePlaylist(id, b));
      case 'DELETE playlists': return ok(api.deletePlaylist(id));
      case 'POST playlists/restore': return ok(api.restorePlaylist(id));
      case 'POST playlists/duplicate': return ok(api.duplicatePlaylist(id), 201);
      case 'GET playlists/entries': return ok(api.entries(id));
      case 'POST playlists/entries': { const e = await api.addEntry(id, b, g('anyway') === '1'); return [e.existing ? 200 : 201, e]; }
      case 'PUT playlists/order': return ok(api.orderEntries(id, (b as { ids: string[] }).ids));
      case 'GET entries': { const n = (k: string) => (g(k) === null ? undefined : Number(g(k))); return ok(api.searchEntries({ q: g('q') ?? undefined, type: g('type') ?? undefined, status: g('status') ?? undefined, tag: g('tag') ?? undefined, key: g('key') ?? undefined, playlistId: g('playlistId') ?? undefined, bpmMin: n('bpmMin'), bpmMax: n('bpmMax') } as EntryQuery)); }
      case 'PATCH entries': return ok(api.updateEntry(id, b));
      case 'DELETE entries': return ok(api.deleteEntry(id));
      case 'POST entries/restore': return ok(api.restoreEntry(id));
      case 'GET export.csv': { const one = g('playlist'), all = await listPlaylists(); return [200, toCsv(one ? all.filter((p) => p.id === one) : all, one ? await listEntries(one) : await searchEntries({}))]; }
      case 'GET backup.json': return ok(makeBackup());
      case 'POST restore': return ok(api.restoreBackup(body));
      default: throw new Error(`No such address: ${method} ${path}`);
    }
  };
  // What a test holds on to must not change behind its back.
  try { const [status, v] = await run(); return { status, body: (typeof v === 'object' && v !== null && !('undo' in v) ? structuredClone(v) : v) as T }; }
  catch (e) {
    if (!(e instanceof ApiFailure)) throw e;
    const error = { code: e.code, message: e.message };
    return { status: STATUS[e.code], body: { error } as T, error };
  }
}
