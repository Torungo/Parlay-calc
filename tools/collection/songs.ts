/**
 * No song twice.
 *
 * Discogs lists every pressing on its own: the first single, the reissue, the album with the single on it, the best-of. In a crate that is the
 * same song again and again. So a record is a repeat when it is a version of one that is already there, or when it shares a song with one:
 * the same name, by the same artist. "Carmen / Old Buzzard" and an album with "Carmen" on it cannot both get in.
 *
 * Names are compared without case, accents, articles and spaces, and long ones may differ by a letter, because "Yekermo Sew" is
 * "Yekermo Saw" on the next record. What stays: the same song played by somebody else, because that is another recording.
 */

/** Plain letters and spaces. Accents go where they are only accents. In Japanese, Hindi or Thai those marks are part of the letter, so they stay. */
export const normal = (s: string): string => (/^[ -~]*$/.test(s) ? s.toLowerCase().replace(/['`]/g, '').replace(/&/g, ' and ').replace(/[^a-z0-9]+/g, ' ').trim() /* the same, only quicker */ : s.toLowerCase().normalize('NFKD').replace(/([\p{Script=Latin}\p{Script=Greek}\p{Script=Cyrillic}\p{Script=Arabic}\p{Script=Hebrew}])\p{M}+/gu, '$1').normalize('NFC')
  .replace(/['’`´]/g, '').replace(/&/g, ' and ').replace(/[^\p{L}\p{N}\p{M}]+/gu, ' ').trim());

/** Text in brackets that says which copy this is. */
const COPY = /\b(re ?master(ed|izado)?|re ?issue|reedici[oó]n|re ?press(ing)?|deluxe|expanded|anniversary|edition|edici[oó]n|mono|stereo|est[eé]reo|promo(tional)?|limited|bonus|digital|original)\b/i;
/** Text in brackets that says which version. In a crate that is still the same song. */
const VERSION = /\b(version|versi[oó]n|remix(es)?|mix|mixes|edit|instrumental|live|en vivo|ao vivo|demo|dub|extended|vocal|acapella|a cappella|feat|ft|featuring|with|con)\b/i;
/** Text in brackets that tells two records apart: "(Vol. 2)", "(II)", "(1974)". */
const PART = /\d|^\s*[ivx]+\s*$|\b(vol|volume|volumen|part|parte|pt)\b/i;
const TAIL = /\s+(re ?mastered|remaster|ep|e p|lp|single|mono|stereo)$/, VERSION_TAIL = /\s+(remix|remixes|instrumental|version|dub)$/, FEAT = /\s+(feat|ft|featuring) .+$/;
/** The two halves of one long song. On a single that is still one song. On an album, "Part 2" is another album. */
const HALVES = /\s+(parts?|partes?|pts?)( (\d+|i{1,3}|iv|v|one|two|uno|dos|and|y|e|a|b))+$/;
const ARTICLE = /^(the|a|an|el|la|los|las|lo|le|les|o|os|as|il|der|die|das) (?=\S)/;
/** Names that many different songs have. They say nothing. */
const NAMELESS = new Set(['', 'untitled', 'no title', 'sin titulo', 'sin nombre', 'sem titulo', 'sans titre', 'ohne titel', 'unknown', 'st', 's t', 'self titled', 'demo', 'demo tape', 'promo', 'sampler', 'test pressing', 'white label', 'intro', 'introduction', 'introduccion', 'outro', 'interlude', 'interludio', 'instrumental',
  'version', 'dub', 'theme', 'tema', 'medley', 'popurri', 'potpourri', 'pot pourri', 'part 1', 'part 2', 'part one', 'part two', 'side a', 'side b', 'side 1', 'side 2', 'side one', 'side two', 'lado a', 'lado b', 'face a', 'face b', 'seite a', 'seite b', 'finale', 'final', 'overture', 'ouverture', 'prelude', 'reprise', 'bonus beats', 'bonus track', 'acapella', 'skit', 'jam', 'blues', 'solo', 'allegro', 'andante', 'adagio', 'presto', 'largo', 'menuetto', 'scherzo', 'rondo', 'moderato', 'allegretto', 'dialogue', 'credits', 'main title', 'end title', 'end titles']);
const joined = (s: string): string => s.replace(/ /g, '');

/** One song name in its plainest form, or null when it does not name a song. `single`: this title is on a single. */
export function songKey(title: string, single = false): string | null {
  const bare = title.replace(/\s*[([{]([^)\]}]*)[)\]}]/g, (all, inside: string) => (COPY.test(inside) || VERSION.test(inside) || !PART.test(inside) ? ' ' : all));
  let s = normal(bare) || normal(title);
  for (let was = ''; was !== s;) { was = s; s = s.replace(TAIL, '').replace(VERSION_TAIL, '').replace(FEAT, ''); if (single) s = s.replace(HALVES, ''); }
  if (NAMELESS.has(s)) return null;
  return joined(s.replace(ARTICLE, ''));
}
/** The songs a title names. A 45 is called "Side A / Side B" on Discogs, a title in two alphabets "真赤な太陽 = Makka Na Taiyo", an album just has its own name. */
export function songsOf(title: string, single = false): string[] {
  const sides = title.split(/\s+[/=]\s+/);
  return [...new Set([title, ...(sides.length > 1 ? sides : [])].map((t) => songKey(t, single)).filter((s): s is string => s !== null))];
}

const JOINED = /\s*(?:,|;|\/|\+|&|=|\bfeat(?:uring)?\b\.?|\bft\b\.?|\bvs\b\.?|\bwith\b|\band\b|\by\b|\be\b|\bcon\b|\bcom\b|\bavec\b|\bund\b|\bet\b)\s*/i;
/** "Y Su Orquesta" is on half the records of the 1950s, so it cannot tell that two of them are by the same person. */
const BACKING = /^((su|sus|his|her|their|the|la|el|seu|sua|seus|son|ses|sein|seine) )?(gran |great |big |all )?(orquesta|orquestra|orchestra|orchestre|orchester|orkester|conjunto|combo|bands?|banda|grupo|group|groupe|trio|cuarteto|quartet|quartett|quinteto|quintet|sexteto|sextet|septeto|septet|ensemble|coro|coros|choir|chorus|friends|amigos|others|otros|co|company|stars|rhythm|ritmo|marimba|mariachi|soloists|strings)$/;
/** Everyone in a credit, so "Los Silvertones Y Carlos Martinez" still counts as Los Silvertones. The whole credit is in there too. */
export function namesIn(credit: string, all: string[] = []): string[] {
  const clean = (s: string) => normal(s.replace(/\s\(\d{1,5}\)/g, '').replace(/\*/g, '')).replace(ARTICLE, '');
  return [...new Set([clean(credit), ...[...all, ...credit.split(JOINED)].map(clean).filter((n) => n.length > 1 && !BACKING.test(n))])];
}

/** At most `max` letters changed, added or left out, from places i and j on. */
function within(a: string, b: string, max: number, i = 0, j = 0): boolean {
  while (i < a.length && j < b.length && a[i] === b[j]) { i++; j++; }
  const x = a.length - i, y = b.length - j;
  if (!x || !y) return x + y <= max;
  if (!max || Math.abs(x - y) > max) return false;
  return within(a, b, max - 1, i + 1, j + 1) || within(a, b, max - 1, i + 1, j) || within(a, b, max - 1, i, j + 1);
}
const digits = (s: string): string => s.replace(/\D/g, '');
/** The same word but for a letter. Short ones have to be equal, and "Vol. 1" is never "Vol. 2". */
const nearly = (a: string, b: string, one: number, two: number): boolean => {
  if (a === b) return true;
  const n = Math.min(a.length, b.length);
  return n >= one && Math.abs(a.length - b.length) < 3 && within(a, b, n >= two ? 2 : 1) && digits(a) === digits(b);
};
const sameTitle = (a: string, b: string): boolean => nearly(a, b, 10, 18);
/** "Fela Kuti" is "Fela Ransome Kuti". One word is not enough for that: the Beatles are not the Beatles Revival Band. */
function sameName(a: string, b: string): boolean {
  if (nearly(joined(a), joined(b), 8, 14)) return true;
  const [few, many] = [a.split(' '), b.split(' ')].sort((x, y) => x.length - y.length);
  return few.length > 1 && few.every((w) => many.includes(w));
}
const meet = (a: string[], b: string[]): boolean => a.some((x) => b.some((y) => sameName(x, y)));

export type Songlike = { id: number; title: string; artist: string; artists?: string[]; master?: number; single?: boolean; /** names of the songs on it */ tracks?: string[] };
/** Credits that are nobody in particular. Their titles have to be equal to the letter. */
const NOBODY = new Set(['various', 'various artists', 'unknown artist', 'no artist', 'anonymous', 'varios', 'artistes varies', 'traditional']);
/** The first letters of what tells an artist apart: "Orquesta Aragón" starts with "arag". */
const start = (name: string): string => joined(name.replace(/^((gran|super|orquesta|orquestra|orchestra|orchestre|conjunto|grupo|groupe|group|banda|combo|trio|cuarteto|quinteto|sexteto|septeto|coro|los|las|the|dj|mc) )+/, '')).slice(0, 4);
type Seen = { song: string; who: string[] };

/** Remembers which songs are already there. */
export class Songs {
  private masters = new Set<number>();
  private songs = new Map<string, string[][]>();
  /** Long names, to find the ones that differ by a letter: by how the artist starts and by the first two, and the last two, letters of the song. A slip can only spoil one of the two. */
  private long = new Map<string, Seen[]>();

  private read(c: Songlike): { songs: string[]; who: string[] } {
    return { songs: [...new Set([...songsOf(c.title, c.single), ...(c.tracks ?? []).flatMap((t) => songsOf(t, c.single))])], who: namesIn(c.artist, c.artists) };
  }
  /** The song that is already there, or null when this record is new. */
  repeat(c: Songlike): string | null {
    if (c.master && this.masters.has(c.master)) return 'another version of it';
    const { songs, who } = this.read(c);
    for (const s of songs) if (this.songs.get(s)?.some((others) => meet(who, others))) return s;
    for (const s of songs) {
      if (s.length < 10) continue;
      for (const w of who) for (const k of [`${start(w)}|${s.slice(0, 2)}`, `${start(w)}|${s.slice(-2)}|`]) for (const x of this.long.get(k) ?? []) if (Math.abs(x.song.length - s.length) < 3 && sameTitle(s, x.song) && meet(who, x.who)) return s;
    }
    return null;
  }
  add(c: Songlike): void {
    if (c.master) this.masters.add(c.master);
    const { songs, who } = this.read(c), push = <T>(m: Map<string, T[]>, k: string, v: T) => { const l = m.get(k); if (l) l.push(v); else m.set(k, [v]); };
    for (const s of songs) {
      push(this.songs, s, who); if (s.length < 10) continue;
      const seen = { song: s, who }; for (const w of who) if (!NOBODY.has(w)) { push(this.long, `${start(w)}|${s.slice(0, 2)}`, seen); push(this.long, `${start(w)}|${s.slice(-2)}|`, seen); }
    }
  }
  /** True when it was new, and is now remembered. */
  take(c: Songlike): boolean { if (this.repeat(c)) return false; this.add(c); return true; }
}
