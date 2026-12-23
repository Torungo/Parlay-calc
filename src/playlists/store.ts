/** All my crates and what is in them. The screen changes at once; the browser's storage is told right after, and a refusal puts things back. */
import { create } from 'zustand';
import { api, ApiFailure } from '@/engine/api';
import type { Entry, EntryPatch, NewEntry, Playlist, Video } from '@shared/types';
import { onOtherTab } from '@/engine/crates/shelf';
import { toast, useToasts } from '@/state/toasts';
import { entryTitle, mergeOrder } from './logic';

type Fields = Pick<Playlist, 'name' | 'type' | 'color' | 'label'>;
export type SaveState = 'saving' | 'saved' | 'error';
export type Added = { entry: Entry; /** it was already in that crate, nothing was added */ existing: boolean };
type S = {
  list: Playlist[]; entries: Record<string, Entry[]>;
  status: 'idle' | 'loading' | 'ready' | 'error'; error: string | null;
  /** Autosave state per entry id. */
  saves: Record<string, SaveState>;
  /** Goes up on every change, so a search on screen knows to look again. */
  rev: number;
  lastUsed: string | null;

  load: () => Promise<void>;
  create: (p: Fields) => Promise<Playlist | null>;
  update: (id: string, p: Partial<Fields>) => Promise<void>;
  remove: (id: string) => Promise<void>;
  duplicate: (id: string) => Promise<Playlist | null>;
  reorder: (ids: string[]) => Promise<void>;

  /** `anyway`: also when that song is already in there from another release. */
  addEntry: (playlistId: string, e: NewEntry, anyway?: boolean) => Promise<Added | null>;
  /** Changes an entry now and saves it after `wait` ms of quiet. Returns the changed entry. */
  patchEntry: (e: Entry, p: Omit<EntryPatch, 'playlistId'>, wait?: number) => Entry;
  retrySave: (id: string) => void;
  removeEntry: (e: Entry, quiet?: boolean) => Promise<void>;
  moveEntry: (e: Entry, to: string) => Promise<void>;
  reorderEntries: (playlistId: string, ids: string[]) => Promise<void>;
  /** Looks the record up on Discogs and keeps its video with the entry. null = Discogs has none. */
  findVideo: (e: Entry) => Promise<Video | null>;
};

const UNSENT = 'Not saved. This browser would not keep it.';
const LAST = 'world-crate.last-crate';
const remembered = (): string | null => { try { return localStorage.getItem(LAST); } catch { return null; } };
const why = (e: unknown): string => (e instanceof ApiFailure || e instanceof Error ? e.message : 'Something went wrong.');
const byPosition = <T extends { position: number }>(l: T[]): T[] => [...l].sort((a, b) => a.position - b.position);

type Draft = { patch: EntryPatch; timer: ReturnType<typeof setTimeout> | undefined; sending: Promise<void> | null };
const drafts = new Map<string, Draft>();
/** Entries that are being edited while their crate is not loaded here. */
const loose = new Map<string, Entry>();
let changes = 0; // so a slow load() never overwrites something I did meanwhile
let loading: Promise<void> | null = null;

export const usePlaylists = create<S>((set, get) => {
  const changed = (p: Partial<S> | ((s: S) => Partial<S>)): void => { changes++; set((s) => ({ ...(typeof p === 'function' ? p(s) : p), rev: s.rev + 1 })); };
  const put = (id: string, f: (l: Entry[]) => Entry[]): void => changed((s) => {
    const next = f(s.entries[id] ?? []);
    return { entries: { ...s.entries, [id]: next }, list: s.list.map((p) => (p.id === id ? { ...p, count: next.length } : p)) };
  });
  const swap = (e: Entry): void => { if (get().entries[e.playlistId]?.some((x) => x.id === e.id)) put(e.playlistId, (l) => l.map((x) => (x.id === e.id ? e : x))); else { loose.set(e.id, e); changed({}); } };
  const refill = async (playlistId: string): Promise<void> => { const l = await api.entries(playlistId); put(playlistId, () => l.map(withDraft)); };
  const withDraft = (e: Entry): Entry => { const d = drafts.get(e.id); return d ? { ...e, ...d.patch } : e; };
  const setSave = (id: string, v: SaveState): void => set((s) => ({ saves: { ...s.saves, [id]: v } }));

  const flush = async (id: string): Promise<void> => {
    const d = drafts.get(id);
    if (!d) return;
    clearTimeout(d.timer);
    if (d.sending) { await d.sending; return flush(id); }
    const { patch } = d;
    if (!Object.keys(patch).length) { drafts.delete(id); return; }
    d.patch = {};
    let failed: unknown = null;
    setSave(id, 'saving');
    d.sending = api.updateEntry(id, patch).then((saved) => {
      // Only take over what I have not changed again since.
      const now = findEntry(id);
      if (now) swap({ ...saved, playlistId: now.playlistId, position: now.position, ...d.patch });
    }).catch((e: unknown) => { failed = e; });
    await d.sending;
    d.sending = null;
    if (failed) {
      if (failed instanceof ApiFailure && (failed.code === 'bad_request' || failed.code === 'not_found')) {
        drafts.delete(id); setSave(id, 'error');
        toast(`Not saved. ${why(failed)}`);
        await get().load();
        return;
      }
      d.patch = { ...patch, ...d.patch }; // keep what I typed
      const first = get().saves[id] !== 'error';
      setSave(id, 'error');
      if (first) toast(UNSENT, { label: 'Try again', run: () => get().retrySave(id) });
      return;
    }
    if (Object.keys(d.patch).length) return; // newer edits already have their own timer
    drafts.delete(id);
    setSave(id, 'saved');
    if (!Object.values(get().saves).includes('error')) { const t = useToasts.getState(); t.items.filter((x) => x.text === UNSENT).forEach((x) => t.dismiss(x.id)); }
  };

  const api_ = async <T>(run: () => Promise<T>, back: () => void, what: string): Promise<T | null> => {
    try { return await run(); } catch (e) { back(); toast(`${what} ${why(e)}`); return null; }
  };

  // Closing the window in the middle of a sentence should not lose it.
  if (typeof window !== 'undefined') {
    const now = () => { if (document.visibilityState === 'hidden') for (const id of drafts.keys()) void flush(id); };
    document.addEventListener('visibilitychange', now); window.addEventListener('pagehide', now);
    onOtherTab(() => { if (get().status === 'ready') void get().load(); });
  }

  return {
    list: [], entries: {}, status: 'idle', error: null, saves: {}, rev: 0, lastUsed: remembered(),

    load: () => (loading ??= (async () => {
      if (get().status !== 'ready') set({ status: 'loading', error: null });
      try {
        for (let tries = 0; tries < 5; tries++) {
          const seen = changes;
          const [list, all] = await Promise.all([api.playlists(), api.searchEntries({})]);
          if (seen !== changes) continue;
          const entries: Record<string, Entry[]> = Object.fromEntries(list.map((p) => [p.id, []]));
          for (const e of all) entries[e.playlistId]?.push(withDraft(e));
          loose.clear();
          set((s) => ({ list, entries, status: 'ready', error: null, rev: s.rev + 1 }));
          break;
        }
        if (get().status === 'loading') set({ status: 'ready' });
      } catch (e) { set(get().status === 'ready' ? {} : { status: 'error', error: why(e) }); }
    })().finally(() => { loading = null; })),

    create: async (p) => {
      const made = await api_(() => api.createPlaylist(p), () => {}, 'The crate was not made.');
      if (made) changed((s) => ({ list: [...s.list, made], entries: { ...s.entries, [made.id]: [] }, status: 'ready' }));
      return made;
    },
    update: async (id, p) => {
      const old = get().list.find((x) => x.id === id);
      if (!old) return;
      const apply = (f: Partial<Playlist>): void => changed((s) => ({ list: s.list.map((x) => (x.id === id ? { ...x, ...f } : x)) }));
      apply(p);
      const saved = await api_(() => api.updatePlaylist(id, p), () => apply({ name: old.name, type: old.type, color: old.color, label: old.label }), 'Not changed.');
      if (saved) apply({ updatedAt: saved.updatedAt });
    },
    remove: async (id) => {
      const gone = get().list.find((x) => x.id === id);
      if (!gone) return;
      const bring = (): void => changed((s) => ({ list: byPosition([...s.list.filter((x) => x.id !== id), gone]) }));
      await Promise.all((get().entries[id] ?? []).map((e) => flush(e.id)));
      changed((s) => ({ list: s.list.filter((x) => x.id !== id) }));
      const done = api.deletePlaylist(id);
      toast(`${gone.name} deleted`, { label: 'Undo', run: () => {
        bring();
        void api_(async () => { await done.catch(() => {}); await api.restorePlaylist(id); await get().load(); }, () => changed((s) => ({ list: s.list.filter((x) => x.id !== id) })), 'The crate could not be brought back.');
      } });
      try { await done; } catch (e) { bring(); toast(`Not deleted. ${why(e)}`); }
    },
    duplicate: async (id) => {
      await Promise.all((get().entries[id] ?? []).map((e) => flush(e.id)));
      const made = await api_(() => api.duplicatePlaylist(id), () => {}, 'Not duplicated.');
      if (made) { changes++; await get().load(); }
      return made;
    },
    reorder: async (ids) => {
      const old = get().list, by = new Map(old.map((p) => [p.id, p]));
      const next = mergeOrder(old.map((p) => p.id), ids).map((id, position) => ({ ...by.get(id)!, position }));
      changed({ list: next });
      await api_(() => api.orderPlaylists(next.map((p) => p.id)), () => changed({ list: old }), 'The order was not saved.');
    },

    addEntry: async (playlistId, e, anyway = false) => {
      const got = await api_(() => api.addEntry(playlistId, e, anyway), () => {}, 'Not saved.');
      if (!got) return null;
      const { existing, ...entry } = got; // `existing` when it was already there
      if (!existing) put(playlistId, (l) => [...l.filter((x) => x.id !== entry.id), entry]);
      set({ lastUsed: playlistId });
      try { localStorage.setItem(LAST, playlistId); } catch { /* private window */ }
      return { entry, existing: !!existing };
    },
    patchEntry: (e, p, wait = 0) => {
      const next = { ...(findEntry(e.id) ?? e), ...p };
      swap(next);
      const d = drafts.get(e.id) ?? { patch: {}, timer: undefined, sending: null };
      drafts.set(e.id, d);
      d.patch = { ...d.patch, ...p };
      clearTimeout(d.timer);
      setSave(e.id, 'saving');
      d.timer = setTimeout(() => void flush(e.id), wait);
      return next;
    },
    retrySave: (id) => { void flush(id); },
    removeEntry: async (e, quiet = false) => {
      await flush(e.id);
      const at = (get().entries[e.playlistId] ?? []).findIndex((x) => x.id === e.id);
      const old = findEntry(e.id) ?? e;
      const bring = (): void => put(e.playlistId, (l) => (l.some((x) => x.id === e.id) ? l : [...l.slice(0, at), old, ...l.slice(at)]));
      put(e.playlistId, (l) => l.filter((x) => x.id !== e.id));
      const done = api.deleteEntry(e.id);
      if (!quiet) toast(`${entryTitle(e)} removed`, { label: 'Undo', run: () => {
        if (at >= 0) bring();
        void api_(async () => { await done.catch(() => {}); await api.restoreEntry(e.id); await refill(e.playlistId); }, () => put(e.playlistId, (l) => l.filter((x) => x.id !== e.id)), 'It could not be brought back.');
      } });
      try { await done; } catch (x) { if (at >= 0) bring(); toast(`Not removed. ${why(x)}`); }
    },
    moveEntry: async (e, to) => {
      if (to === e.playlistId) return;
      await flush(e.id);
      const from = e.playlistId, order = (get().entries[from] ?? []).map((x) => x.id), cur = findEntry(e.id) ?? e;
      const name = get().list.find((p) => p.id === to)?.name ?? 'the other crate';
      put(from, (l) => l.filter((x) => x.id !== e.id));
      put(to, (l) => [...l, { ...cur, playlistId: to }]);
      const back = (): void => {
        put(to, (l) => l.filter((x) => x.id !== e.id));
        put(from, (l) => { const by = new Map([...l, cur].map((x) => [x.id, x])); return [...order.flatMap((id) => by.get(id) ?? []), ...l.filter((x) => !order.includes(x.id))]; });
      };
      const saved = await api_(() => api.updateEntry(e.id, { playlistId: to }), back, 'Not moved.');
      if (!saved) return;
      put(to, (l) => l.map((x) => (x.id === e.id ? { ...x, position: saved.position } : x)));
      toast(`Moved to ${name}`, { label: 'Undo', run: () => {
        back();
        void api_(async () => { await api.updateEntry(e.id, { playlistId: from }); await api.orderEntries(from, (get().entries[from] ?? []).map((x) => x.id)); }, () => void get().load(), 'It could not be moved back.');
      } });
    },
    reorderEntries: async (playlistId, ids) => {
      const old = get().entries[playlistId] ?? [], by = new Map(old.map((e) => [e.id, e]));
      const next = mergeOrder(old.map((e) => e.id), ids).map((id, position) => ({ ...by.get(id)!, position }));
      put(playlistId, () => next);
      await api_(() => api.orderEntries(playlistId, next.map((e) => e.id)), () => put(playlistId, () => old), 'The order was not saved.');
    },
    findVideo: async (e) => {
      const d = await api.release(e.release.id);
      const video = d.trackVideos[e.track?.key ?? '*']?.video ?? (e.track ? null : d.videos[0] ?? null);
      if (video) get().patchEntry(e, { video });
      return video;
    },
  };
});

/** The newest version of an entry, wherever it is now. */
export const findEntry = (id: string): Entry | undefined => {
  for (const l of Object.values(usePlaylists.getState().entries)) { const e = l.find((x) => x.id === id); if (e) return e; }
  return loose.get(id);
};
/** Same, but follows changes. Falls back to the given one. */
export const useEntry = (e: Entry): Entry => { usePlaylists((s) => s.rev); return findEntry(e.id) ?? e; };

const NONE: (string | null)[] = [];
const covers = new WeakMap<Entry[], (string | null)[]>();
/** Covers for a small closed crate, one per record, front first. Same array for the same entries, so nothing redraws for nothing. */
export const coversOf = (l: Entry[] | undefined): (string | null)[] => {
  if (!l?.length) return NONE;
  let c = covers.get(l);
  if (!c) { const by = new Map(l.map((e) => [e.release.id, e.release.thumb ?? e.release.cover])); c = [...by.values()].slice(0, 12); covers.set(l, c); }
  return c;
};
