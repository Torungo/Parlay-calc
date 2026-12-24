/**
 * What the site is doing right now. The screens and the 3D layers never call each other: they read this, and change it with `go`.
 */
import { byId } from '@shared/countries';
import type { CountryId, Filters, Kept, MyCrate, Rec } from '@shared/types';
import { create } from 'zustand';
import * as kept from '../kept';
import * as records from '../records';

/** planet: in orbit. crate: standing at a crate in a country. record: one record pulled out of it. mine: one of my own crates, the same crate with my records in it. */
export type View = 'planet' | 'crate' | 'record' | 'mine';
export type Panel = 'genre' | 'decade' | 'search' | 'help' | null;
export type Toast = { id: number; text: string; undo?: () => void; /** The page shows this in another way already; only say it to screen readers. */ quiet?: boolean };

export type State = {
  view: View;
  /** The counts are there. Until then the planet is dark. */
  ready: boolean;
  /** One plain sentence when something could not be loaded. */
  problem: string | null;
  filters: Filters;
  /** The country under the pointer, or the one highlighted in search. */
  hover: CountryId | null;
  /** Where I am, or null in orbit and in my own crates. */
  country: CountryId | null;
  /** The planet is spinning to a surprise: this is where it will stop. The planet layer spins, then calls go.visit. */
  roulette: CountryId | null;

  /** The records in the crate, front to back. A new `deckId` means a new deal, `dealt` false that it is still being fetched. */
  deck: Rec[]; deckId: number; dealt: boolean;
  /** How many more this search has after this crate. */
  left: number;
  /** Which one stands at the front. */
  front: number;
  /** All sleeves out of the crate and up on a wall. */
  wall: boolean;
  /** record view: the back of the sleeve is up. */
  turned: boolean;
  /** What the small player plays. The disc of this record spins faster. */
  playing: Rec | null;

  crates: MyCrate[]; kept: Kept[];
  /** The crate that S saves into. */
  target: string | null;
  /** view mine: which of my crates is open. null in every other view. */
  mine: string | null;

  panel: Panel;
  toast: Toast | null;
};

export const useStore = create<State>()(() => ({
  view: 'planet', ready: false, problem: null, filters: { genre: null, decade: null }, hover: null, country: null, roulette: null,
  deck: [], deckId: 0, dealt: true, left: 0, front: 0, wall: false, turned: false, playing: null,
  crates: [], kept: [], target: null, mine: null, panel: null, toast: null,
}));
const get = useStore.getState, set = useStore.setState;

/** Things that happen, rather than things that are. */
type Events = {
  /** A record was just saved. The crate layer flies a copy of the sleeve to `dock` and then says `docked`. */
  keep: { rec: Rec; index: number };
  docked: { rec: Rec };
  /** The end of the crate, or an empty place: a small knock. */
  bump: { dir: 1 | -1 };
};
const heard: { [K in keyof Events]?: Set<(e: Events[K]) => void> } = {};
export const events = {
  on<K extends keyof Events>(k: K, f: (e: Events[K]) => void): () => void { const s = ((heard[k] as Set<(e: Events[K]) => void> | undefined) ??= new Set() as never) as Set<(e: Events[K]) => void>; s.add(f); return () => { s.delete(f); }; },
  emit<K extends keyof Events>(k: K, e: Events[K]): void { (heard[k] as Set<(e: Events[K]) => void> | undefined)?.forEach((f) => f(e)); },
};
/** Where saved records fly to: the "Your crates" button. The interface puts its element here. */
export const dock: { el: Element | null } = { el: null };

let ask = 0; // the newest request wins
async function fill(country: CountryId, filters: Filters, first: number | null = null): Promise<void> {
  const mine = ++ask; set({ dealt: false });
  try {
    const { deck, left } = await records.deal(country, filters), one = first === null ? null : await records.find(country, first);
    if (mine !== ask) return;
    set((s) => ({ deck: one ? [one, ...deck.filter((r) => r.id !== one.id)] : deck, left, front: 0, deckId: s.deckId + 1, dealt: true, problem: null, view: one && s.view === 'crate' ? 'record' : s.view }));
  } catch {
    if (mine === ask) set((s) => ({ deck: [], left: 0, front: 0, deckId: s.deckId + 1, dealt: true, problem: 'The records did not load. Check your connection and try again.' }));
  }
}
const deckOf = (crateId: string): Rec[] => get().kept.filter((k) => k.crateId === crateId).map((k) => k.rec);
let toasts = 0;
export const say = (text: string, undo?: () => void, quiet?: boolean): void => set({ toast: { id: ++toasts, text, undo, quiet } });

export const go = {
  async start(): Promise<void> {
    await Promise.all([
      records.loadIndex().then(() => set({ ready: true, problem: null }), () => set({ problem: 'The records did not load. Check your connection and try again.' })),
      go.reloadMine(),
    ]);
  },
  hover(id: CountryId | null): void { if (get().hover !== id) { set({ hover: id }); if (id) records.prefetch(id); } },
  /** Dive to a country and deal its records. With `record`, that one stands at the front and comes out. */
  visit(id: CountryId, record: number | null = null): void {
    if (!byId[id]) return;
    set({ view: 'crate', country: id, hover: null, roulette: null, panel: null, wall: false, turned: false, mine: null, deck: [], front: 0, left: 0 });
    void fill(id, get().filters, record);
  },
  /** Spin the planet and see where it stops. From a crate: straight over to another country. */
  anywhere(): void {
    const { filters, country, view } = get(), to = records.anywhere(filters, country); if (!to) { say('Nothing matches anywhere. Try any year or any music.'); return; }
    if (view !== 'planet') { go.visit(to); return; }
    records.prefetch(to); set({ view: 'planet', country: null, mine: null, panel: null, wall: false, turned: false, hover: null, roulette: to });
  },
  filter(f: Partial<Filters>): void {
    const filters = { ...get().filters, ...f }; set({ filters, panel: null });
    const { view, country } = get(); if (country && view !== 'planet' && view !== 'mine') { if (view === 'record') set({ view: 'crate', turned: false }); void fill(country, filters); }
  },
  /** In orbit: what the planet would look like with these filters, while I am still turning the reel. Nothing is dealt. The reel puts the old ones back if I choose nothing. */
  peek(filters: Filters): void { set({ filters }); },
  /** The next records from the same search. */
  deal(): void { const { country, filters } = get(); if (!country) return; set({ view: 'crate', turned: false }); void fill(country, filters); },

  /** Bring this sleeve to the front. */
  front(i: number): void { const { deck, front } = get(), to = Math.max(0, Math.min(deck.length - 1, Math.round(i))); if (to !== front && deck.length) set({ front: to }); },
  flip(by: 1 | -1): void {
    const { deck, front, view } = get(), to = front + by;
    if (!deck.length || to < 0 || to >= deck.length) { events.emit('bump', { dir: by }); return; }
    set({ front: to, turned: view === 'record' ? false : get().turned });
  },
  /** Pull a sleeve out, the front one if none is named. */
  pull(i = get().front): void { const { deck, view } = get(); if (!deck[i] || view === 'planet') return; set({ front: i, view: 'record', turned: false, wall: false }); },
  /** Puts these right behind the front record and flips to them: more by the same artist, from the same label. Ones that are already in the crate move up. */
  tuck(recs: Rec[]): void {
    const { deck, front, view } = get(), now = deck[front]; if (!now || !recs.length || view === 'mine') return;
    const ids = new Set(recs.map((r) => r.id)); ids.delete(now.id); const add = recs.filter((r) => ids.has(r.id)), before = deck.slice(0, front).filter((r) => !ids.has(r.id));
    if (add.length) set({ deck: [...before, now, ...add, ...deck.slice(front + 1).filter((r) => !ids.has(r.id))], front: before.length + 1, turned: false });
  },
  putBack(): void { if (get().view === 'record') set({ view: get().mine ? 'mine' : 'crate', turned: false }); },
  turn(): void { if (get().view === 'record') set({ turned: !get().turned }); },
  wall(on = !get().wall): void { if (get().deck.length && (get().view === 'crate' || get().view === 'mine')) set({ wall: on }); },
  /** One step out: panel, record, wall, crate, planet. */
  back(): void {
    const s = get();
    if (s.panel) set({ panel: null }); else if (s.view === 'record') go.putBack(); else if (s.wall) set({ wall: false });
    else if (s.view !== 'planet') go.home();
  },
  home(): void { ask++; set({ view: 'planet', country: null, mine: null, roulette: null, hover: null, panel: null, wall: false, turned: false, dealt: true }); },
  play(rec: Rec | null): void { set({ playing: rec }); },
  panel(p: Panel): void { set({ panel: get().panel === p ? null : p }); },

  // ---------- My crates ----------
  /** Runs a change from src/kept and shows the result, or says why it did not work. `go.mine(kept.edit(id, { note }))` */
  async mine(change: Promise<kept.Mine>): Promise<boolean> { try { set(await change); return true; } catch (e) { say((e as Error).message); return false; } },
  async reloadMine(): Promise<void> { try { set(await kept.load()); } catch { say('This browser does not let the site save anything. Private windows do that.'); } },
  /** Save the front record. One press, no questions: it goes into the crate I used last. Saving it again takes it out. In one of my own crates it is taken out of that one. */
  async keep(crateId: string | null = null): Promise<void> {
    const s = get(), rec = s.deck[s.front], to = crateId ?? s.mine ?? s.target ?? s.crates[0]?.id; if (!rec || !to || s.view === 'planet') return;
    const crate = s.crates.find((c) => c.id === to), there = s.kept.find((k) => k.crateId === to && k.rec.id === rec.id);
    try {
      if (there) { set(await kept.remove(there.id)); say(`Taken out of ${crate?.name}`, () => { void kept.putBack(there).then(set); }); return; }
      set({ ...(await kept.add(to, rec)), target: to }); events.emit('keep', { rec, index: s.front }); say(`Saved in ${crate?.name}`, undefined, true);
    } catch (e) { say((e as Error).message); }
  },
  isKept: (rec: Rec | undefined, s: State = get()): Kept | undefined => (rec ? s.kept.find((k) => k.rec.id === rec.id && (!s.mine || k.crateId === s.mine)) : undefined),
  /** One of my own crates, the one I used last if none is named. */
  openMine(id: string | null = get().target): void {
    if (!id) return; ask++; const deck = deckOf(id);
    set((s) => ({ view: 'mine', mine: id, country: null, hover: null, roulette: null, panel: null, wall: false, turned: false, deck, deckId: s.deckId + 1, front: 0, left: 0, dealt: true }));
  },
};
/** While one of my crates is open, the crate shows what is in it, also after I take something out. */
useStore.subscribe((s, was) => {
  if (!s.mine || s.kept === was.kept) return;
  const deck = deckOf(s.mine); if (deck.length === s.deck.length && deck.every((r, i) => r.id === s.deck[i].id)) return;
  set({ deck, deckId: s.deckId + 1, front: Math.max(0, Math.min(s.front, deck.length - 1)), view: deck.length ? s.view : 'mine' });
});
