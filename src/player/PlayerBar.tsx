import { useEffect, useLayoutEffect, useRef, useState } from 'react';
import { motion } from 'motion/react';
import { Range } from '@/app/Range';
import { clock } from '@/lib/format';
import { spring, useCalm } from '@/lib/motion';
import { useApp } from '@/state/app';
import { usePlayer, type PlayItem } from '@/state/player';
import { IconButton } from '@/ui';
import { savedVolume, saveVolume, togglePlayback } from './control';
import { createEngine, type YouTubeEngine } from './engine';
import { validLoop } from './loop';
import { Problem } from './Problem';
import './player.css';

const indexIn = (queue: PlayItem[], item: PlayItem | null) => (item ? queue.findIndex((q) => q.release.id === item.release.id && q.track?.key === item.track?.key) : -1);

/**
 * The player. Mounted once and never unmounted, so the YouTube iframe inside it survives everything I do in the app.
 *
 * It also sets `--dock` on :root, the height reserved at the bottom of the window. Everything that reaches the
 * bottom edge should end at `bottom: var(--dock)`:
 *   nothing loaded   0px
 *   from 1000px      the bar. The video (356 x 200) stands on it at the left; --dock-video-w and --dock-video-h say how much
 *                    it sticks out, so a layer can step aside
 *   below 1000px     the bar plus the 200px the video stands in (full width up to 720px); --dock-video-* are 0
 */
export function PlayerBar() {
  const item = usePlayer((s) => s.item);
  const state = usePlayer((s) => s.state);
  const loop = usePlayer((s) => s.loop);
  const queue = usePlayer((s) => s.queue);
  const { next, prev, stop, setLoop } = usePlayer.getState();
  const calm = useCalm();
  const [code, setCode] = useState<number | null>(null);
  const [volume, setVolume] = useState(savedVolume);
  const audible = useRef(volume || 80); // where unmute goes back to
  const host = useRef<HTMLDivElement>(null);
  const cover = useRef<HTMLButtonElement>(null);
  const engine = useRef<YouTubeEngine | null>(null);

  // What was playing stays drawn while the bar slides away.
  const [last, setLast] = useState<PlayItem | null>(item);
  if (item && item !== last) setLast(item);
  const shown = item ?? last;
  const on = item !== null;

  useEffect(() => {
    const store = usePlayer.getState();
    const e = createEngine(host.current!, {
      tick: (p) => { if (usePlayer.getState().item) store._tick(p); },
      loop: () => usePlayer.getState().loop,
      ended: () => { const s = usePlayer.getState(); if (indexIn(s.queue, s.item) + 1 < s.queue.length) s.next(); },
      error: (c) => { setCode(c); if (c !== null) store._tick({ state: 'blocked' }); },
      volume: (v) => setVolume((old) => (Math.round(v) === old ? old : Math.round(v))),
    }, savedVolume());
    engine.current = e;
    store._engine(e);
    return () => { usePlayer.getState()._engine(null); e.destroy(); };
  }, []);

  useLayoutEffect(() => { document.documentElement.classList.toggle('has-player', on); }, [on]); // --dock itself is in player.css

  // Back online: try again without being asked.
  useEffect(() => {
    if (state !== 'offline') return;
    const again = () => engine.current?.play();
    window.addEventListener('online', again);
    return () => window.removeEventListener('online', again);
  }, [state]);

  // Media keys. The browser may prefer what YouTube's own frame announces; then this does nothing.
  useEffect(() => {
    const ms = navigator.mediaSession;
    if (!ms || typeof MediaMetadata === 'undefined') return;
    if (!item) { ms.metadata = null; return; }
    ms.metadata = new MediaMetadata({
      title: item.track?.title ?? item.release.title, artist: item.release.artist, album: item.release.title,
      artwork: item.release.cover ? [{ src: new URL(item.release.cover, location.href).href }] : [],
    });
    const p = usePlayer.getState();
    ms.setActionHandler('play', () => p.engine?.play());
    ms.setActionHandler('pause', () => p.engine?.pause());
    ms.setActionHandler('previoustrack', () => p.prev());
    ms.setActionHandler('nexttrack', () => p.next());
  }, [item]);

  const at = indexIn(queue, item);
  const hasNext = at >= 0 && at + 1 < queue.length;
  const active = state === 'playing' || state === 'loading';
  const openRecord = () => { if (item) useApp.getState().openRecord(item.release, cover.current?.getBoundingClientRect() ?? null); };
  const changeVolume = (v: number) => { if (v > 0) audible.current = v; setVolume(v); saveVolume(v); engine.current?.setVolume(v); };
  // A click in the video moves the keyboard into YouTube's page. Take it back when the mouse leaves, so Space and the arrows work here.
  const takeFocusBack = () => { const el = document.activeElement; if (el instanceof HTMLIFrameElement && host.current?.contains(el)) el.blur(); };

  return (
    <motion.section
      className="play" aria-label="Player" data-on={on} data-state={state} inert={!on} initial={false}
      animate={on ? { y: 0, opacity: 1, visibility: 'visible' } : { y: calm ? 0 : 290, opacity: 0, transitionEnd: { visibility: 'hidden' } }}
      transition={calm ? { duration: 0.12 } : spring.sheet}
    >
      <div className="play-video" onMouseLeave={takeFocusBack}><div className="play-host" ref={host} /></div>
      {item && (state === 'blocked' || state === 'offline') && <Problem key={`${item.release.id}/${item.track?.key}/${state}`} item={item} code={code} offline={state === 'offline'} hasNext={hasNext} onRetry={() => engine.current?.play()} />}
      {shown && (
        <div className="play-bar">
          <button type="button" className="play-what" ref={cover} onClick={openRecord} title="Open the record">
            <span className="play-art"><span className="play-disc"><i /></span><span className="play-cover">{(shown.release.thumb ?? shown.release.cover) && <img src={(shown.release.thumb ?? shown.release.cover)!} alt="" width={52} height={52} />}</span></span>
            <span className="play-words">
              <span className="play-title">{shown.track?.title ?? shown.release.title}</span>
              <span className="play-artist">{shown.release.artist}</span>
            </span>
          </button>
          <div className="play-buttons">
            <IconButton name="prev" label="Previous, or back to the start" className="play-prev" onClick={prev} />
            <IconButton name={active ? 'pause' : 'play'} label={active ? 'Pause' : 'Play'} className="play-main" onClick={togglePlayback} />
            <IconButton name="next" label="Next" onClick={next} disabled={!hasNext} />
          </div>
          <Progress />
          <div className="play-side">
            {validLoop(loop) && <button type="button" className="play-loop" onClick={() => setLoop(null)} title="Stop looping" aria-label={`Looping ${clock(loop.from)} to ${clock(loop.to)}. Stop looping`}>Looping <span className="play-loop-span">{clock(loop.from)} to {clock(loop.to)}</span></button>}
            <div className="play-volume">
              <IconButton name="volume" label={volume === 0 ? 'Sound on' : 'Mute'} aria-pressed={volume === 0} onClick={() => changeVolume(volume === 0 ? audible.current : 0)} />
              <Range label="Volume" value={volume} max={100} onCommit={changeVolume} onDraft={(v) => { if (v !== null) engine.current?.setVolume(v); }} />
            </div>
            <IconButton name="up" label="Open the record" className="play-open" onClick={openRecord} />
            <IconButton name="close" label="Close the player" onClick={stop} />
          </div>
        </div>
      )}
    </motion.section>
  );
}

/** On its own because the time changes four times a second. */
function Progress() {
  const time = usePlayer((s) => s.time);
  const duration = usePlayer((s) => s.duration);
  const state = usePlayer((s) => s.state);
  const loop = usePlayer((s) => s.loop);
  const [draft, setDraft] = useState<number | null>(null);
  const pct = (s: number) => `${Math.min(100, Math.max(0, (s / duration) * 100))}%`;
  return (
    <div className="play-progress">
      <span className="play-time">{state === 'loading' ? 'Loading' : clock(draft ?? time)}</span>
      <Range label="Position in the track" value={time} max={duration || 1} step={0.1} disabled={!duration} text={(v) => `${clock(v)} of ${clock(duration)}`} onDraft={setDraft} onCommit={(v) => usePlayer.getState().seek(v)}>
        {validLoop(loop) && duration > 0 && <span className="play-region" style={{ left: pct(loop.from), right: `calc(100% - ${pct(loop.to)})` }} />}
      </Range>
      <span className="play-time play-total">{duration ? clock(duration) : ''}</span>
    </div>
  );
}
