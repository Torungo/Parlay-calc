import { create } from 'zustand';
import type { ReleaseCard, Track, Video } from '@shared/types';

export type PlayItem = { release: ReleaseCard; track: Pick<Track, 'key' | 'title' | 'position' | 'duration'> | null; video: Video };
/** Agent E's YouTube component registers itself here; everyone else only calls the store. */
export type Engine = { load: (id: string, at: number) => void; play: () => void; pause: () => void; seek: (s: number) => void };
export type PlayState = 'idle' | 'loading' | 'playing' | 'paused' | 'ended' | 'blocked' /* embedding disabled, removed, region */ | 'offline';

type S = {
  item: PlayItem | null; queue: PlayItem[]; state: PlayState; time: number; duration: number;
  loop: { from: number; to: number } | null; engine: Engine | null;
  play: (item: PlayItem, opts?: { at?: number; queue?: PlayItem[] }) => void;
  toggle: () => void; seek: (s: number) => void; next: () => void; prev: () => void;
  setLoop: (l: { from: number; to: number } | null) => void;
  stop: () => void;
  _engine: (e: Engine | null) => void; _tick: (p: Partial<Pick<S, 'time' | 'duration' | 'state'>>) => void;
};
const same = (a: PlayItem, b: PlayItem) => a.release.id === b.release.id && a.track?.key === b.track?.key;
export const usePlayer = create<S>((set, get) => ({
  item: null, queue: [], state: 'idle', time: 0, duration: 0, loop: null, engine: null,
  play: (item, o = {}) => {
    const cur = get(), at = o.at ?? 0;
    // Same video already loaded: just jump, so markers feel instant.
    if (cur.item?.video.youtubeId === item.video.youtubeId && cur.engine && !['idle', 'blocked', 'offline'].includes(cur.state)) {
      set({ item, queue: o.queue ?? cur.queue, loop: null }); cur.engine.seek(at); cur.engine.play(); return;
    }
    set({ item, queue: o.queue ?? [item], state: 'loading', time: at, duration: 0, loop: null });
    cur.engine?.load(item.video.youtubeId, at);
  },
  toggle: () => { const { state, engine, item } = get(); if (!item || !engine) return; state === 'playing' ? engine.pause() : engine.play(); },
  seek: (s) => { set({ time: s }); get().engine?.seek(s); },
  next: () => { const { queue, item, play } = get(); const i = item ? queue.findIndex((q) => same(q, item)) : -1; if (i >= 0 && queue[i + 1]) play(queue[i + 1], { queue }); },
  prev: () => { const { queue, item, play, time, seek } = get(); if (time > 4) { seek(0); return; } const i = item ? queue.findIndex((q) => same(q, item)) : -1; if (i > 0) play(queue[i - 1], { queue }); else seek(0); },
  setLoop: (loop) => { set({ loop }); if (loop) get().engine?.seek(loop.from); },
  stop: () => { get().engine?.pause(); set({ item: null, queue: [], state: 'idle', time: 0, duration: 0, loop: null }); },
  _engine: (engine) => { set({ engine }); const { item, time } = get(); if (engine && item) engine.load(item.video.youtubeId, time); },
  _tick: (p) => set(p),
}));
