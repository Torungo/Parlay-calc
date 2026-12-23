import type { Engine, PlayState } from '@/state/player';
import { crossedEnd, nextCheck, PlayClock, validLoop, type Loop } from './loop';
import { createFrame, loadYouTube, YT_STATE, type YTNamespace, type YTPlayer } from './youtube';

type Hooks = {
  tick: (p: { time?: number; duration?: number; state?: PlayState }) => void;
  /** Read at every check, so a new loop applies at once. */
  loop: () => Loop | null;
  ended: () => void;
  error: (code: number | null) => void;
  volume: (v: number) => void;
};
export type YouTubeEngine = Engine & { setVolume: (v: number) => void; destroy: () => void };

const START_TIMEOUT = 15_000;

/** One iframe inside `host`, made on the first play and kept for the life of the page. */
export function createEngine(host: HTMLElement, hooks: Hooks, volume: number): YouTubeEngine {
  let player: YTPlayer | null = null;
  let ready = false;
  let gone = false;
  let starting = false;
  let want: { id: string; at: number } | null = null;
  let framed = ''; // the id in the iframe address
  let playing = false;
  let started = false; // this video has played at least once, so buffering is a hiccup and not "loading"
  let buffering = false;
  let failed = false;
  let wantPlay = true;
  let timer: ReturnType<typeof setTimeout> | undefined;
  let deadline: ReturnType<typeof setTimeout> | undefined;
  let prev = 0;
  let prevAt = 0;
  let jumpAt = 0; // a loop jump was sent and has not shown up yet
  let settle: { target: number; until: number } | null = null; // I just jumped: ignore old times that still trickle in
  let volumeSetAt = 0;
  const clock = new PlayClock();

  const offline = () => { clearTimeout(deadline); starting = false; hooks.tick({ state: 'offline' }); };
  const dropFrame = () => { player = null; ready = false; clearTimeout(timer); host.replaceChildren(); };

  const look = () => {
    clearTimeout(timer);
    if (!player || !ready || gone) return;
    const now = performance.now();
    const rate = player.getPlaybackRate?.() || 1;
    const time = clock.read(player.getCurrentTime() || 0, now, playing && !buffering, rate);
    if (settle && now < settle.until && Math.abs(time - settle.target) > 1.5) { if (playing) timer = setTimeout(look, 40); return; }
    settle = null;
    const loop = hooks.loop();
    if (playing && validLoop(loop)) {
      const lost = jumpAt > 0 && now - jumpAt > 1200 && time >= loop.to - 0.05; // the jump never happened, send it again
      if (jumpAt && time < loop.to - 0.05) jumpAt = 0;
      if (lost || (!jumpAt && crossedEnd(prev, time, ((now - prevAt) / 1000) * rate, loop))) {
        jumpAt = now;
        clock.reset();
        player.seekTo(loop.from, true);
        hooks.tick({ time: loop.from });
      }
    } else jumpAt = 0;
    prev = time; prevAt = now;
    if (!jumpAt) hooks.tick({ time, duration: player.getDuration() || 0 });
    if (now - volumeSetAt > 1500) hooks.volume(player.isMuted() ? 0 : player.getVolume());
    if (playing) timer = setTimeout(look, nextCheck(time, loop, rate));
  };

  const onState = (s: number) => {
    buffering = s === YT_STATE.buffering;
    if (s === YT_STATE.playing) {
      clearTimeout(deadline);
      failed = false; playing = true; started = true;
      hooks.tick({ state: 'playing' });
      prevAt = performance.now(); prev = player?.getCurrentTime() ?? 0;
      look();
      return;
    }
    if (failed) return; // YouTube also reports "unstarted" after an error
    if (s === YT_STATE.buffering && started) return; // keep showing "playing" through a hiccup
    playing = false;
    if (s === YT_STATE.paused) { clearTimeout(deadline); hooks.tick({ state: 'paused' }); look(); }
    else if (s === YT_STATE.cued) { clearTimeout(deadline); hooks.tick({ state: 'paused' }); }
    else if (s === YT_STATE.ended) {
      const loop = hooks.loop();
      if (validLoop(loop) && player) { player.seekTo(loop.from, true); player.playVideo(); return; } // loop end sits at the very end of the video
      look();
      hooks.tick({ state: 'ended' });
      hooks.ended();
    } else hooks.tick({ state: 'loading' });
  };

  const onReady = () => {
    if (!player || gone) return;
    ready = true;
    player.setVolume(volume); volumeSetAt = performance.now();
    if (!want) return;
    if (want.id !== framed) player.loadVideoById({ videoId: want.id, startSeconds: want.at });
    else if (want.at % 1) player.seekTo(want.at, true); // the address only takes whole seconds
    if (wantPlay) player.playVideo(); else player.pauseVideo();
  };

  const mount = (yt: YTNamespace) => {
    if (gone || !want || !wantPlay || player) return;
    framed = want.id;
    const frame = createFrame(want.id, want.at);
    host.replaceChildren(frame);
    player = new yt.Player(frame, {
      events: {
        onReady,
        onStateChange: (e) => onState(e.data),
        onError: (e) => { clearTimeout(deadline); failed = true; playing = false; clearTimeout(timer); hooks.error(e.data); },
        onAutoplayBlocked: () => { clearTimeout(deadline); playing = false; hooks.tick({ state: 'paused' }); },
      },
    });
  };

  /** Never ready: YouTube is unreachable. Ready but not started: let me press play in the video itself. */
  const watch = () => {
    clearTimeout(deadline);
    deadline = setTimeout(() => { if (ready) hooks.tick({ state: 'paused' }); else { dropFrame(); offline(); } }, START_TIMEOUT);
  };

  return {
    load(id, at) {
      want = { id, at }; wantPlay = true; started = false; failed = false; playing = false; jumpAt = 0; settle = null;
      clock.reset(); clearTimeout(timer);
      hooks.error(null);
      hooks.tick({ state: 'loading' });
      watch();
      if (player) { if (ready) player.loadVideoById({ videoId: id, startSeconds: at }); return; }
      if (starting) return;
      starting = true;
      loadYouTube().then((yt) => { starting = false; mount(yt); }, () => { if (!gone) offline(); });
    },
    play() {
      wantPlay = true;
      if (ready) player?.playVideo();
      else if (!player && !starting && want) this.load(want.id, want.at);
    },
    pause() {
      wantPlay = false; clearTimeout(deadline);
      if (ready) player?.pauseVideo(); else hooks.tick({ state: 'paused' });
    },
    seek(s) {
      if (want) want.at = s;
      clock.reset(); jumpAt = 0; prev = s; prevAt = performance.now();
      if (!ready || !player) return;
      settle = { target: s, until: prevAt + 600 };
      player.seekTo(s, true);
      if (playing) look();
    },
    setVolume(v) {
      volume = v; volumeSetAt = performance.now();
      if (!ready || !player) return;
      if (v > 0 && player.isMuted()) player.unMute();
      player.setVolume(v);
    },
    destroy() { gone = true; clearTimeout(timer); clearTimeout(deadline); if (ready) player?.destroy(); host.replaceChildren(); player = null; ready = false; },
  };
}
