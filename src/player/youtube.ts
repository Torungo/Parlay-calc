/**
 * The YouTube IFrame API: lazy script loading, the small part of its types used here,
 * and the meaning of its error codes. https://developers.google.com/youtube/iframe_api_reference
 */
export type YTPlayer = {
  loadVideoById: (o: { videoId: string; startSeconds?: number }) => void;
  playVideo: () => void;
  pauseVideo: () => void;
  seekTo: (seconds: number, allowSeekAhead: boolean) => void;
  getCurrentTime: () => number;
  getDuration: () => number;
  getPlaybackRate: () => number;
  setVolume: (v: number) => void;
  getVolume: () => number;
  isMuted: () => boolean;
  unMute: () => void;
  destroy: () => void;
};
type Events = {
  onReady?: () => void;
  onStateChange?: (e: { data: number }) => void;
  onError?: (e: { data: number }) => void;
  onAutoplayBlocked?: () => void;
};
export type YTNamespace = { Player: new (el: HTMLElement, o: { events: Events }) => YTPlayer };
declare global {
  interface Window { YT?: Partial<YTNamespace>; onYouTubeIframeAPIReady?: () => void }
}

export const YT_STATE = { unstarted: -1, ended: 0, playing: 1, paused: 2, buffering: 3, cued: 5 } as const;

/** Plain sentences for the codes YouTube documents, plus 153 (no referrer reached YouTube). */
const REASONS: Record<number, string> = {
  2: 'This YouTube link is not a valid video.',
  5: 'YouTube could not play this video here.',
  100: 'This video was removed or made private.',
  101: 'The owner only lets this video play on YouTube itself.',
  150: 'The owner only lets this video play on YouTube itself.',
  153: 'YouTube could not tell which page is asking. A privacy extension may hide it. Allow it for this site and play it again.',
};
export const blockedReason = (code: number | null): string => (code !== null && REASONS[code]) || 'YouTube would not play this video here.';

export const API_SRC = 'https://www.youtube.com/iframe_api';
const TIMEOUT_MS = 12_000;
let pending: Promise<YTNamespace> | null = null;

/** Adds the API script the first time something plays. A failed load can be tried again. */
export function loadYouTube(): Promise<YTNamespace> {
  if (window.YT?.Player) return Promise.resolve(window.YT as YTNamespace);
  if (pending) return pending;
  pending = new Promise<YTNamespace>((resolve, reject) => {
    const script = document.createElement('script');
    const fail = () => { clearTimeout(timer); script.remove(); pending = null; reject(new Error('YouTube could not be reached')); };
    const timer = setTimeout(fail, TIMEOUT_MS);
    window.onYouTubeIframeAPIReady = () => { clearTimeout(timer); resolve(window.YT as YTNamespace); };
    script.src = API_SRC;
    script.async = true;
    script.onerror = fail;
    document.head.append(script);
  });
  return pending;
}

/** The iframe is written by hand so the referrer policy is there before the first request. Without it YouTube answers with error 153. */
export function createFrame(videoId: string, at: number): HTMLIFrameElement {
  const p = new URLSearchParams({ enablejsapi: '1', origin: window.location.origin, playsinline: '1', rel: '0', autoplay: '1' });
  if (at >= 1) p.set('start', String(Math.floor(at)));
  const f = document.createElement('iframe');
  f.referrerPolicy = 'strict-origin-when-cross-origin';
  f.allow = 'autoplay; encrypted-media; fullscreen; picture-in-picture';
  f.title = 'YouTube player';
  f.src = `https://www.youtube.com/embed/${encodeURIComponent(videoId)}?${p}`;
  return f;
}
