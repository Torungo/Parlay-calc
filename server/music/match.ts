/** Which linked YouTube video plays which track. A wrong match is worse than none, so every word has to be explained. */
import type { Track, Video } from '../../shared/types';

/** Words that say "this is another recording". They must agree on both sides. */
const VERSIONS: [string, RegExp][] = [
  ['remix', /\b(re-?mix(ed)?|rmx|re-?edit|edit|rework|bootleg|mashup)\b/], ['live', /\b(live|en vivo|ao vivo|en directo)\b/], ['instrumental', /\b(instrumental|inst)\b/],
  ['cover', /\bcover(ed)? (by|version)\b|\bkaraoke\b|\btribute\b/], ['dub', /\bdub\b/], ['demo', /\bdemo\b/], ['acoustic', /\bacoustic\b/], ['alternate', /\b(alternate|alt take|outtake|take \d+)\b/],
  ['extended', /\b(extended|12 ?inch|12 mix|club mix)\b/], ['part 1', /\b(pt|part|parte) ?(1|i|one)\b/], ['part 2', /\b(pt|part|parte) ?(2|ii|two)\b/], ['part 3', /\b(pt|part|parte) ?(3|iii|three)\b/],
  ['reprise', /\breprise\b/], ['a cappella', /\ba ?cappella\b/], ['slowed', /\b(slowed|sped up|nightcore|8d)\b/], ['cut', /\b(reaction|lesson|tutorial|sampled|sample)\b/],
];
const NOISE = new Set('official video audio music lyrics lyric letra hq hd uhd 4k 1080p 720p vinyl lp ep album single 45 45rpm rpm 7 12 7inch 12inch inch rip from the original version stereo mono remaster remastered full song track side a b record records recordings label release released by feat ft featuring with and y e de del la el los las clip visualizer topic rare new year circa disco cancion musica'.split(' '));
const WHOLE = /\b(full (album|lp|ep|record)|whole album|complete album|(album|disco|disque|lp) complet[oa]?|completo)\b/;

export const normal = (s: string): string => s.toLowerCase().normalize('NFKD').replace(/\p{M}/gu, '').replace(/['’`´]/g, '').replace(/&/g, ' and ').replace(/[^\p{L}\p{N}]+/gu, ' ').trim();
const versions = (s: string): string => VERSIONS.filter(([, re]) => re.test(normal(s))).map(([n]) => n).join();
const bare = (s: string): string => normal(s.replace(/\([^)]*\)|\[[^\]]*\]|\{[^}]*\}/g, ' '));
const words = (s: string): string[] => (s ? s.split(' ') : []);
const seconds = (d: string | null): number | null => { const p = (d ?? '').split(':').map(Number); return d && p.length >= 2 && p.every(Number.isFinite) ? p.reduce((a, b) => a * 60 + b, 0) : null; };
function plausible(track: number | null, video: number | null): boolean {
  return track === null || video === null || track <= 0 || (video >= track * 0.8 - 10 && video <= track * 1.25 + 45);
}

/** Position of `needle` as whole consecutive words, or -1. */
function find(hay: string[], needle: string[]): number {
  if (!needle.length) return -1;
  outer: for (let i = 0; i + needle.length <= hay.length; i++) { for (let j = 0; j < needle.length; j++) if (hay[i + j] !== needle[j]) continue outer; return i; }
  return -1;
}

export function matchVideos(tracks: Track[], videos: Video[], artist: string, album: string): Record<string, Video> {
  const out: Record<string, Video> = {};
  const playable = tracks.filter((t) => !t.heading).map((t) => ({ t, title: bare(t.title) || normal(t.title), v: versions(t.title), s: seconds(t.duration) })).filter((x) => x.title);
  const extra = (t: Track | null) => new Set([...words(normal(artist)), ...words(normal(album)), ...words(normal(t?.artist ?? '')), ...(t?.credits ?? []).flatMap((c) => words(normal(c.name)))]);
  const total = playable.every((x) => x.s !== null) ? playable.reduce((a, x) => a + x.s!, 0) : null;

  for (const video of videos) {
    const whole = bare(video.title) || normal(video.title), v = versions(video.title);
    if (WHOLE.test(normal(video.title))) { if (!out['*']) out['*'] = video; continue; }
    // Dash, bar, quote and slash separated pieces, without a leading "A1".
    const pieces = video.title.replace(/\([^)]*\)|\[[^\]]*\]/g, ' ').split(/\s+[-–—|/~:]+\s+|["“”«»]/).map((p) => normal(p.replace(/^\s*[A-H]\d{1,2}[.:)\s]+/, ''))).filter(Boolean);
    const hits = playable.filter((x) => {
      if (x.v !== v || !plausible(x.s, video.seconds)) return false;
      const need = words(x.title);
      if (x.title === whole) return true;
      const hay = words(whole), at = find(hay, need);
      if (at < 0) return false;
      const explained = extra(x.t);
      // Words outside the track title must be the artist, the album, the position, a year or filler.
      const rest = hay.filter((_, i) => i < at || i >= at + need.length).filter((w) => !explained.has(w) && !NOISE.has(w) && !/^(19|20)\d\d$/.test(w) && w !== normal(x.t.position));
      if (rest.length) return false;
      // The title must stand on its own piece, or be long enough not to be an accident ("Love" inside an artist name).
      return pieces.includes(x.title) || (need.length >= 2 && x.title.length >= 8);
    });
    // "Sun" and "Sun Ra Blues" can both fit: keep the longest title only.
    const longest = Math.max(0, ...hits.map((h) => h.title.length)), best = hits.filter((h) => h.title.length === longest);
    if (best.length === 1) { out[best[0].t.key] ??= video; continue; }
    if (best.length > 1) {
      // Same title twice on the record: only a clear difference in length can tell them apart.
      const close = best.filter((h) => h.s !== null && video.seconds !== null && Math.abs(h.s - video.seconds) <= 5);
      if (close.length === 1) out[close[0].t.key] ??= video;
      continue;
    }
    // Named after the album and about as long as all of it.
    if (pieces.includes(bare(album)) && video.seconds !== null && video.seconds >= 900 && total !== null && Math.abs(video.seconds - total) <= total * 0.15) out['*'] ??= video;
  }
  return out;
}
