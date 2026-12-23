import type { Entry } from '@shared/types';
import { usePlayer, type PlayItem } from '@/state/player';
import { toast } from '@/state/toasts';
import { plural } from './logic';
import { usePlaylists } from './store';

export const toItem = (e: Entry): PlayItem | null => (e.video ? { release: e.release, track: e.track, video: e.video } : null);
export const sameItem = (i: PlayItem | null, e: Entry): boolean => !!i && i.release.id === e.release.id && (i.track?.key ?? null) === (e.track?.key ?? null);
/** Is this entry the one in the player? */
export const useIsCurrent = (e: Entry): boolean => usePlayer((s) => sameItem(s.item, e));

/** Plays an entry, with the rest of the crate queued behind it. Looks for a video first when none is saved. */
export const playEntry = async (e: Entry, o: { at?: number; among?: Entry[] } = {}): Promise<boolean> => {
  const p = usePlayer.getState();
  if (o.at === undefined && sameItem(p.item, e) && p.state !== 'idle') { p.toggle(); return true; }
  let entry = e;
  if (!entry.video) {
    try {
      const video = await usePlaylists.getState().findVideo(e);
      if (!video) { toast('No video is linked to this one. Open it to paste a link.'); return false; }
      entry = { ...e, video };
    } catch (x) { toast(`No video could be looked up. ${(x as Error).message}`); return false; }
  }
  const queue = (o.among ?? []).map((x) => (x.id === e.id ? toItem(entry)! : toItem(x))).filter((x) => x !== null);
  usePlayer.getState().play(toItem(entry)!, { at: o.at, ...(queue.length ? { queue } : {}) });
  return true;
};
export const playAll = (list: Entry[]): void => {
  const queue = list.map(toItem).filter((x) => x !== null);
  if (!queue.length) { toast('None of these have a video yet. Open one to find or paste a link.'); return; }
  usePlayer.getState().play(queue[0], { queue, at: 0 });
  if (queue.length < list.length) toast(`Playing ${queue.length} of ${list.length}. ${plural(list.length - queue.length, 'record')} without a video ${list.length - queue.length === 1 ? 'is' : 'are'} skipped.`);
};

// The store hears the time a few times per second. In between, carry it on with the real clock so a marker lands where I heard it.
let seenAt = 0;
usePlayer.subscribe((s, p) => { if (s.time !== p.time || s.state !== p.state) seenAt = performance.now(); });
export const playheadNow = (): number => { const { time, state } = usePlayer.getState(); return state === 'playing' ? time + Math.min(0.6, (performance.now() - seenAt) / 1000) : time; };
