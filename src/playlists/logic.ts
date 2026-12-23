import type { Entry, EntryQuery, Marker } from '@shared/types';
import { clock, parseClock } from '@/lib/format';
// One set of matching rules for the search across all crates and the filters inside an open crate. That file is pure.
export { fold, matches } from '@/engine/crates/search';

/** 102 -> "1:42", 102.4 -> "1:42.4" */
export const showTime = (s: number): string => { const t = Math.round(s * 10); return clock(Math.floor(t / 10)) + (t % 10 ? `.${t % 10}` : ''); };
/** Accepts "1:42", "102", "1:42.5" and "1:42,5". Seconds past 59 are a typo when minutes are given. */
export const readTime = (v: string): number | null => {
  const s = v.trim().replace(',', '.');
  if (s.split(':').slice(1).some((p) => Number(p) >= 60)) return null;
  const n = parseClock(s);
  return n === null || n > 360_000 ? null : Math.round(n * 10) / 10;
};
export const sortMarkers = (m: Marker[]): Marker[] => [...m].sort((a, b) => a.seconds - b.seconds);

/** `shown` is a new order for some of `all`. The rest keep their places. */
export const mergeOrder = (all: string[], shown: string[]): string[] => { const set = new Set(shown), next = shown.values(); return all.map((id) => (set.has(id) ? next.next().value! : id)); };
export const moveItem = <T>(list: T[], from: number, to: number): T[] => { const out = [...list], [x] = out.splice(from, 1); out.splice(Math.max(0, Math.min(out.length, to)), 0, x); return out; };

/** The loop between the two chosen markers, early one first. null when they are gone or too close. */
export const loopOf = (markers: Marker[], chosen: string[]): { from: number; to: number } | null => {
  const at = markers.filter((m) => chosen.includes(m.id)).map((m) => m.seconds).sort((a, b) => a - b);
  return at.length === 2 && at[1] - at[0] >= 0.1 ? { from: at[0], to: at[1] } : null;
};
/** Choosing a third marker lets go of the one chosen first. */
export const chooseMarker = (chosen: string[], id: string): string[] => (chosen.includes(id) ? chosen.filter((x) => x !== id) : [...chosen, id].slice(-2));

export const isFiltering = (q: EntryQuery): boolean => Object.entries(q).some(([k, v]) => k !== 'playlistId' && v !== undefined && v !== '');
export const entryTitle = (e: Pick<Entry, 'release' | 'track'>): string => e.track?.title ?? e.release.title;
export const plural = (n: number, one: string, many = `${one}s`): string => `${n.toLocaleString('en-US')} ${n === 1 ? one : many}`;
export const STATUS_LABEL: Record<Entry['status'], string> = { 'to-chop': 'To chop', chopped: 'Chopped', used: 'Used' };
