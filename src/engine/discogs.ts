/** Turns Discogs' loose JSON into our types. Nothing here throws on odd data: a missing value becomes null. */
import { countryForDiscogsName } from '@shared/countries';
import type { Credit, ReleaseCard, ReleaseDetail, Track, Video } from '@shared/types';
import { rarity } from './rarity';
import { matchVideos } from './match';
import { parseYouTubeId } from './youtube';

/** Discogs' two image hosts, and only real pictures. The browser loads them straight from there. */
export function picture(raw: unknown): string | null {
  if (typeof raw !== 'string' || raw.length > 4000) return null;
  try {
    const u = new URL(raw);
    return u.protocol === 'https:' && (u.hostname === 'i.discogs.com' || u.hostname === 'img.discogs.com') && !u.port && !u.username && !u.password && !/spacer\.gif/i.test(u.pathname) ? u.href : null;
  } catch { return null; }
}

type Obj = Record<string, unknown>;
const obj = (v: unknown): Obj => (v !== null && typeof v === 'object' && !Array.isArray(v) ? (v as Obj) : {});
const list = (v: unknown): unknown[] => (Array.isArray(v) ? v : []);
const str = (v: unknown): string | null => (typeof v === 'string' && v.trim() ? v.trim() : typeof v === 'number' ? String(v) : null);
const int = (v: unknown): number => { const n = typeof v === 'string' ? Number.parseInt(v, 10) : v; return typeof n === 'number' && Number.isFinite(n) ? Math.trunc(n) : 0; };
/** An owner count, or null when Discogs sent none. Never zero for missing. */
const countOf = (v: unknown): number | null => (typeof v === 'number' || (typeof v === 'string' && /^\d+$/.test(v)) ? int(v) : null);
const strings = (v: unknown): string[] => [...new Set((Array.isArray(v) ? v : [v]).map(str).filter((s): s is string => s !== null))];
const known = (s: string | null): string | null => (s && !/^(none|not on label)$/i.test(s) ? s : null);
/** "1973", 1973, "1973-05-00" and "197?" all occur. Only a whole plausible year counts. */
export const parseYear = (v: unknown): number | null => { const m = /^\s*(\d{4})(?!\d)/.exec(String(v ?? '')); const y = m ? Number(m[1]) : 0; return y >= 1860 && y <= 2100 ? y : null; };

/** Display form of an artist name: no "(2)" and no trailing "*" (Discogs' mark for a name variation). */
export const cleanName = (s: string): string =>
  s.replace(/\s\(\d{1,3}\)(?=$|\*|\s|[,&/+;])/g, '').replace(/(\S)\*(?=$|\s|[,&/+;])/g, '$1').replace(/\s+/g, ' ').trim();

export function splitTitle(s: string): { rawArtist: string; artist: string; title: string } {
  const at = s.indexOf(' - ');
  if (at <= 0) return { rawArtist: '', artist: 'Unknown artist', title: s.trim() || 'Untitled' };
  const rawArtist = s.slice(0, at).trim();
  return { rawArtist, artist: cleanName(rawArtist) || 'Unknown artist', title: s.slice(at + 3).trim() || 'Untitled' };
}

/** A card plus the two raw values we need to check and de-duplicate it. */
export type RawCard = ReleaseCard & { masterId: number | null; rawArtist: string };
export const toCard = ({ masterId: _m, rawArtist: _r, ...card }: RawCard): ReleaseCard => card;

export function parseSearchResult(v: unknown): RawCard | null {
  const r = obj(v), id = int(r.id), full = str(r.title), country = str(r.country);
  if (id <= 0 || !full || !country) return null;
  const { rawArtist, artist, title } = splitTitle(full), c = obj(r.community), year = parseYear(r.year);
  return {
    id, title, artist, year, country, countryId: countryForDiscogsName(country, year),
    genres: strings(r.genre), formats: strings(r.format),
    label: known(strings(r.label)[0] ?? null), catno: known(str(r.catno)),
    thumb: picture(r.thumb), cover: picture(r.cover_image) ?? picture(r.thumb),
    rarity: rarity(countOf(c.have), countOf(c.want)),
    masterId: int(r.master_id) || null, rawArtist,
  };
}

const nameOf = (a: Obj): string => cleanName(str(a.anv) ?? str(a.name) ?? '');
export function joinArtists(v: unknown): string | null {
  const as = list(v).map(obj).filter((a) => nameOf(a));
  let out = '';
  as.forEach((a, i) => {
    out += nameOf(a);
    if (i === as.length - 1) return;
    const j = str(a.join) ?? ',';
    out += j === ',' ? ', ' : ` ${j} `;
  });
  return out || null;
}
const credits = (v: unknown): Credit[] => list(v).map(obj).flatMap((a) => {
  const name = nameOf(a), role = str(a.role), tracks = str(a.tracks);
  return name ? [{ name, role: [role ?? 'Credited', tracks ? `(${tracks})` : ''].filter(Boolean).join(' ') }] : [];
});

export function parseTracks(v: unknown, releaseArtist: string): Track[] {
  const out: Track[] = [];
  const push = (t: Obj, heading: boolean) => {
    const artist = joinArtists(t.artists);
    out.push({
      key: String(out.length), position: str(t.position) ?? '', title: str(t.title) ?? 'Untitled', duration: str(t.duration),
      artist: artist && artist.toLowerCase() !== releaseArtist.toLowerCase() ? artist : null, credits: credits(t.extraartists), heading,
    });
  };
  for (const t of list(v).map(obj)) {
    const subs = list(t.sub_tracks).map(obj);
    push(t, t.type_ === 'heading' || subs.length > 0);
    for (const s of subs) push(s, false);
  }
  return out;
}

export function parseVideos(v: unknown): Video[] {
  const seen = new Set<string>();
  return list(v).map(obj).flatMap((x) => {
    const youtubeId = parseYouTubeId(str(x.uri) ?? '');
    if (!youtubeId || seen.has(youtubeId)) return [];
    seen.add(youtubeId);
    return [{ youtubeId, title: str(x.title) ?? 'YouTube video', seconds: int(x.duration) || null }];
  });
}

const COLORS = ['transparent', 'translucent', 'clear', 'white', 'cream', 'ivory', 'bone', 'beige', 'yellow', 'gold', 'golden', 'orange', 'amber', 'peach', 'red', 'burgundy', 'maroon', 'crimson', 'pink', 'magenta', 'purple', 'violet', 'lilac', 'lavender', 'blue', 'navy', 'turquoise', 'aqua', 'teal', 'cyan', 'green', 'olive', 'mint', 'lime', 'brown', 'bronze', 'copper', 'grey', 'gray', 'silver', 'black', 'marbled', 'marble', 'splatter', 'splattered', 'swirl', 'swirled', 'smoke', 'smokey', 'smoky', 'galaxy', 'glitter', 'neon', 'glow'];
const NOT_THE_DISC = /\b(labels?|sleeves?|covers?|jackets?|text|print(ed|ing)?|lettering|cent(er|re)s?|inner|insert|stickers?|logos?|obi|rims?|cassettes?|shell|case|tray|box|font|artwork)\b/i;
/** Color words from the free text of vinyl formats: "Red Marbled, 180g" gives "Red Marbled". "Blue labels" is not a color of the disc. */
export function vinylColor(formats: unknown): string | null {
  for (const f of list(formats).map(obj)) {
    if (!/vinyl|flexi|shellac|lathe|acetate/i.test(str(f.name) ?? '')) continue;
    const words = (str(f.text) ?? '').split(/[,;()]/).filter((part) => !NOT_THE_DISC.test(part))
      .flatMap((part) => part.split(/[^\p{L}]+/u)).filter((w) => COLORS.includes(w.toLowerCase()));
    if (words.length) return [...new Set(words.map((w) => w[0].toUpperCase() + w.slice(1).toLowerCase()))].join(' ');
  }
  return null;
}

export type Pasted = { trackKey: string; video: Video }[];
export function parseRelease(v: unknown, pasted: Pasted, notice: string | null = null): ReleaseDetail | null {
  const r = obj(v), id = int(r.id);
  if (id <= 0) return null;
  const artist = joinArtists(r.artists) ?? 'Unknown artist', title = str(r.title) ?? 'Untitled', year = parseYear(r.year) ?? parseYear(r.released);
  const labels = list(r.labels).map(obj).flatMap((l) => { const name = known(str(l.name)); return name ? [{ name: name.replace(/\s\(\d{1,3}\)$/, ''), catno: known(str(l.catno)) }] : []; });
  const formats = [...new Set(list(r.formats).map(obj).flatMap((f) => [str(f.name), ...strings(f.descriptions)].filter((s): s is string => s !== null)))];
  const images: ReleaseDetail['images'] = list(r.images).map(obj).flatMap((i) => {
    const url = picture(i.uri) ?? picture(i.resource_url);
    return url ? [{ url, type: i.type === 'primary' ? 'primary' as const : 'secondary' as const, width: int(i.width), height: int(i.height) }] : [];
  });
  images.sort((a, b) => Number(b.type === 'primary') - Number(a.type === 'primary'));
  const first = obj(list(r.images)[0]), thumb = picture(r.thumb) ?? picture(first.uri150);
  const c = obj(r.community), country = str(r.country) ?? 'Unknown', tracks = parseTracks(r.tracklist, artist), videos = parseVideos(r.videos);
  const trackVideos: ReleaseDetail['trackVideos'] = {};
  for (const [key, video] of Object.entries(matchVideos(tracks, videos, artist, title, [...labels.map((l) => l.name), country, ...strings(r.genres), ...strings(r.styles)]))) trackVideos[key] = { video, source: 'discogs' };
  for (const p of pasted) trackVideos[p.trackKey] = { video: p.video, source: 'pasted' };
  return {
    id, title, artist, year, country, countryId: countryForDiscogsName(country, year),
    genres: strings(r.genres), formats, label: labels[0]?.name ?? null, catno: labels[0]?.catno ?? null,
    thumb: thumb ?? images[0]?.url ?? null, cover: images[0]?.url ?? thumb, rarity: rarity(countOf(c.have), countOf(c.want)),
    tracks, credits: credits(r.extraartists), labels, images, videos, trackVideos, notes: str(r.notes), notice,
    discogsUrl: `https://www.discogs.com/release/${id}`, vinyl: vinylColor(r.formats),
  };
}
