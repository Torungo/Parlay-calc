import { create } from 'zustand';
import { api, ApiFailure } from '@/engine/api';
import { toast } from './toasts';
import { DEFAULT_FILTERS, type CountryId, type Counts, type Crate, type Entry, type Filters, type ReleaseCard, type Status, type Track, type Video, type WidenOption } from '@shared/types';

/** What the big area shows. The map is always mounted underneath. */
export type View = 'map' | 'crate' | 'shelf' /* all my playlist crates */ | 'playlist';
export type Failure = { code: ApiFailure['code']; message: string };
export type SaveRequest = { card: ReleaseCard; track: Track | null; video: Video | null; from: DOMRect | null };

type S = {
  view: View; country: CountryId | null; filters: Filters; seed: number;
  crate: Crate | null; crateLoading: boolean; crateError: Failure | null; crateIndex: number;
  open: { card: ReleaseCard; from: DOMRect | null; entry: Entry | null } | null; // record pulled out
  playlistId: string | null;
  palette: boolean; // Ctrl+K
  saving: SaveRequest | null;
  status: Status | null; counts: Counts | null; busy: 'dig' | 'anywhere' | null;

  setFilters: (p: Partial<Filters>) => void; // digs again when a country is open
  goTo: (c: CountryId) => void; // fly + open crate
  redig: () => void; // same filters, new sample
  widen: (w: WidenOption) => void;
  digOne: () => Promise<void>; // D: one random record within filters
  anywhere: () => Promise<void>;
  setCrateIndex: (i: number) => void;
  openRecord: (card: ReleaseCard, from?: DOMRect | null, entry?: Entry | null) => void;
  closeRecord: () => void;
  toMap: () => void; toShelf: () => void; toPlaylist: (id: string) => void;
  setPalette: (v: boolean) => void;
  requestSave: (r: SaveRequest) => void; endSave: () => void;
  /** Try a Discogs token. Throws when it is not accepted. */
  connect: (token: string) => Promise<void>;
};

const fail = (e: unknown): Failure => (e instanceof ApiFailure ? { code: e.code, message: e.message } : { code: 'upstream', message: (e as Error).message });
const newSeed = () => Math.floor(Math.random() * 2 ** 31);
let ctl: AbortController | null = null;
const fresh = () => { ctl?.abort(); ctl = new AbortController(); return ctl.signal; };
const aborted = (e: unknown) => (e as Error)?.name === 'AbortError';

export const useApp = create<S>((set, get) => {
  const load = async () => {
    const { country, filters, seed } = get();
    if (!country) return;
    const signal = fresh();
    set({ crateLoading: true, crateError: null });
    try {
      let c = await api.dig(country, filters, seed, signal);
      set({ crate: c, crateIndex: 0, crateLoading: false });
      while (c.pending) {
        await new Promise((r) => setTimeout(r, 1500));
        if (signal.aborted) return;
        c = await api.digProgress(c.digId);
        if (signal.aborted) return;
        set({ crate: c }); // new sleeves are added at the back; keep the index
      }
    } catch (e) { if (!aborted(e)) set({ crateLoading: false, crateError: fail(e) }); }
  };
  return {
    view: 'map', country: null, filters: DEFAULT_FILTERS, seed: newSeed(), crate: null, crateLoading: false, crateError: null, crateIndex: 0, open: null, playlistId: null, palette: false, saving: null, status: null, counts: null, busy: null,
    setFilters: (p) => { set((s) => ({ filters: { ...s.filters, ...p }, seed: newSeed() })); if (get().view === 'crate') { set({ crate: null }); void load(); } },
    goTo: (country) => { set({ country, view: 'crate', seed: newSeed(), crate: null, open: null, palette: false }); void load(); },
    redig: () => { set({ seed: newSeed(), open: null }); void load(); },
    widen: (w) => { const { country, ...f } = w.patch; set((s) => ({ filters: { ...s.filters, ...f }, country: country ?? s.country, seed: newSeed(), crate: null, open: null, view: 'crate' })); void load(); },
    digOne: async () => {
      if (get().busy) return;
      set({ busy: 'dig', crateError: null });
      try { const { country, view, filters } = get(); const r = await api.random(view === 'map' ? null : country, filters); set({ open: { card: r.card, from: null, entry: null } }); if (r.notice) toast(r.notice); }
      catch (e) { set({ crateError: fail(e) }); } finally { set({ busy: null }); }
    },
    anywhere: async () => {
      if (get().busy) return;
      const signal = fresh();
      set({ busy: 'anywhere', crateError: null, open: null });
      try { const c = await api.anywhere(signal); set({ crate: c, country: c.countryId, filters: c.filters, view: 'crate', crateIndex: 0, crateLoading: false }); }
      catch (e) { if (!aborted(e)) set({ crateError: fail(e) }); } finally { set({ busy: null }); }
    },
    setCrateIndex: (crateIndex) => set({ crateIndex }),
    openRecord: (card, from = null, entry = null) => set({ open: { card, from, entry } }),
    closeRecord: () => set({ open: null }),
    toMap: () => { fresh(); set({ view: 'map', open: null, crateLoading: false }); },
    toShelf: () => set({ view: 'shelf', open: null, playlistId: null }),
    toPlaylist: (playlistId) => set({ view: 'playlist', playlistId, open: null }),
    setPalette: (palette) => set({ palette }),
    requestSave: (saving) => set({ saving }), endSave: () => set({ saving: null }),
    connect: async (token) => { set({ status: await api.connect(token), crateError: null }); if (get().view === 'crate') void load(); },
  };
});
