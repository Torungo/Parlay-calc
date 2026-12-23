/** Which linked YouTube video plays which track. A wrong match is worse than none, so every word has to be explained, in brackets or not. */
import type { Track, Video } from '@shared/types';

/** Words that say "this is another recording". They must agree on both sides. */
const VERSIONS: [string, RegExp][] = [
  ['remix', /\b(re ?mix(ed)?|rmx|re ?edit|edit|rework|bootleg|mashup)\b/], ['mix', /\b(mix|mega ?mix|medley|mixtape|non ?stop|minimix|dj set)\b/], ['live', /\b(live|en vivo|ao vivo|en directo|concert|session)\b/],
  ['instrumental', /\b(instrumental|inst|backing track)\b/], ['cover', /\bcover(ed)?\b|\bkaraoke\b|\btribute\b/], ['female', /\bfemale\b/], ['male', /\bmale\b/], ['vocal', /\bvocals?\b/], ['dub', /\bdub\b/], ['demo', /\bdemo\b/], ['acoustic', /\bacoustic\b/],
  ['alternate', /\b(alternat(e|ive)|alt take|outtake|take \d+)\b/], ['extended', /\b(extended|12 ?inch|12 (version|mix)|long version)\b/], ['short', /\b(short version|single version|radio version|snippet|teaser|excerpt|preview)\b/],
  ['part 1', /\b(pt|part|parte) ?(1|i|one)\b/], ['part 2', /\b(pt|part|parte) ?(2|ii|two)\b/], ['part 3', /\b(pt|part|parte) ?(3|iii|three)\b/],
  ['reprise', /\breprise\b/], ['a cappella', /\ba ?cappella\b/], ['slowed', /\b(slowed|sped up|nightcore|8d)\b/], ['other', /\b(reaction|lesson|tutorial|sampled|samples?|interview|documentary)\b/],
];
/** Harmless in any video title. */
const NOISE = new Set('official officiel oficial video videoclip clip audio visualizer lyrics lyric letra hq hd uhd 4k 1080p 720p vinyl lp ep album single 45 45rpm 33 33rpm 78 78rpm rpm 7 12 7inch inch rip from the original version stereo mono remaster remastered full song track side a b record records recordings label release released by feat ft featuring with and y e de del la el los las topic rare circa'.split(' '));
const WHOLE = /\b(full (album|lp|ep|record)|whole album|complete album|(album|disco|disque|lp) complet[oa]?|completo)\b/;
const LONG = 12 * 60;

/** Plain letters and spaces. Accents go where they are only accents. In Japanese, Hindi or Thai those marks are part of the letter, so they stay. */
export const normal = (s: string): string => (/^[ -~]*$/.test(s) ? s.toLowerCase().replace(/['`]/g, '').replace(/&/g, ' and ').replace(/[^a-z0-9]+/g, ' ').trim() /* the same, only quicker */ : s.toLowerCase().normalize('NFKD').replace(/([\p{Script=Latin}\p{Script=Greek}\p{Script=Cyrillic}\p{Script=Arabic}\p{Script=Hebrew}])\p{M}+/gu, '$1').normalize('NFC')
  .replace(/['’`´]/g, '').replace(/&/g, ' and ').replace(/[^\p{L}\p{N}\p{M}]+/gu, ' ').trim());
const versions = (s: string): string => VERSIONS.filter(([, re]) => re.test(normal(s))).map(([n]) => n).join();
const bare = (s: string): string => normal(s.replace(/\([^)]*\)|\[[^\]]*\]|\{[^}]*\}/g, ' '));
const words = (s: string): string[] => (s ? s.split(' ') : []);
const seconds = (d: string | null): number | null => { const p = (d ?? '').split(':').map(Number); return d && p.length >= 2 && p.every(Number.isFinite) ? p.reduce((a, b) => a * 60 + b, 0) : null; };
function plausible(track: number | null, video: number | null): boolean {
  if (video === null) return true;
  if (track === null || track <= 0) return video <= LONG; // could be a whole side or a mix
  return video >= track * 0.8 - 10 && video <= track * 1.35;
}
/** Position of `needle` as whole consecutive words, or -1. */
function find(hay: string[], needle: string[]): number {
  if (!needle.length) return -1;
  outer: for (let i = 0; i + needle.length <= hay.length; i++) { for (let j = 0; j < needle.length; j++) if (hay[i + j] !== needle[j]) continue outer; return i; }
  return -1;
}

/** `context` = other things known about the record (label, country, genre) that a title may mention. */
export function matchVideos(tracks: Track[], videos: Video[], artist: string, album: string, context: string[] = []): Record<string, Video> {
  const out: Record<string, Video> = {};
  const playable = tracks.filter((t) => !t.heading).map((t) => ({ t, title: bare(t.title) || normal(t.title), all: words(normal(t.title)), v: versions(t.title), s: seconds(t.duration) })).filter((x) => x.title);
  const known = [artist, album, ...context].flatMap((s) => words(normal(s)));
  // Writers are left out: "(Rod Stewart)" after a title means his recording, not this one.
  const extra = (t: Track) => new Set([...known, ...words(normal(t.artist ?? '')), ...t.credits.filter((c) => /feat/i.test(c.role)).flatMap((c) => words(normal(c.name)))]);
  const total = playable.length && playable.every((x) => x.s !== null) ? playable.reduce((a, x) => a + x.s!, 0) : null;
  const wholeLength = (s: number | null) => s !== null && total !== null && Math.abs(s - total) <= total * 0.15;
  /** The title without one mention of the artist, so a track called "Love" is not found inside the band Love. */
  const withoutArtist = (hay: string[], t: Track | null) => {
    for (const a of [t?.artist, artist]) { const n = words(normal(a ?? '')), at = find(hay, n); if (at >= 0 && hay.length > n.length) return [...hay.slice(0, at), '|', ...hay.slice(at + n.length)]; }
    return hay;
  };

  for (const video of videos) {
    const plain = normal(video.title), whole = bare(video.title) || plain, v = versions(video.title);
    if (WHOLE.test(plain)) { out['*'] ??= video; continue; }

    // Which different tracks does the title name? "Sun" inside "Sun Ra Blues" is not a second one.
    const hay = withoutArtist(words(plain), null);
    const named = [...new Set(playable.map((x) => x.title))].filter((n) => find(hay, words(n)) >= 0).sort((a, b) => b.length - a.length);
    const separate = named.filter((n, i) => {
      let rest = hay.join(' ');
      for (const longer of named.slice(0, i)) rest = ` ${rest} `.replace(` ${longer} `, ' | ').trim();
      return find(words(rest), words(n)) >= 0;
    });
    if (separate.length > 1) { if (separate.length === new Set(playable.map((x) => x.title)).size && wholeLength(video.seconds)) out['*'] ??= video; continue; }

    // Dash, bar, quote and slash separated pieces, without a leading "A1".
    const pieces = video.title.replace(/\([^)]*\)|\[[^\]]*\]/g, ' ').split(/\s+[-–—|/~:]+\s+|["“”«»]/).map((p) => normal(p.replace(/^\s*[A-H]\d{1,2}[.:)\s]+/, ''))).filter(Boolean);
    const hits = playable.filter((x) => {
      if (x.v !== v || !plausible(x.s, video.seconds)) return false;
      const need = words(x.title), body = withoutArtist(words(plain), x.t), at = find(body, need);
      if (at < 0) return false;
      // Every other word, brackets included, must come from the track title, the artist, the record, or be a year or filler.
      const explained = extra(x.t);
      const rest = body.filter((_, i) => i < at || i >= at + need.length).filter((w) => w !== '|' && !x.all.includes(w) && !explained.has(w) && !NOISE.has(w) && !/^(19|20)\d\d$/.test(w) && w !== normal(x.t.position));
      if (rest.length) return false;
      // The title must stand on its own piece, or be long enough not to be an accident.
      return whole === x.title || pieces.includes(x.title) || (need.length >= 2 && x.title.length >= 8);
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
    if (!v && pieces.includes(bare(album)) && video.seconds !== null && video.seconds >= 900 && wholeLength(video.seconds)) out['*'] ??= video;
  }
  return out;
}
