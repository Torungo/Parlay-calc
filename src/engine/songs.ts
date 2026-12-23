/**
 * No song twice.
 *
 * Discogs lists every pressing on its own: the first single, the reissue, the Peruvian one, the promo. In a crate that is the same song
 * again and again. So two records count as a repeat when they are versions of one Discogs master, or when the same artist has a song of the
 * same name on both. "Carmen / Old Buzzard" and "Carmen / Nueva York" share Carmen, so only one of them gets in.
 *
 * Titles and names are compared without case, accents, articles and spaces, and long ones may differ by a letter, because
 * "Yekermo Sew" is "Yekermo Saw" on the next record. What stays: the same song played by somebody else, because that is another recording.
 */
import type { RawCard } from './discogs';
import { normal } from './match';

/** Text in brackets that says which copy this is. */
const COPY = /\b(re ?master(ed|izado)?|re ?issue|reedici[oó]n|re ?press(ing)?|deluxe|expanded|anniversary|edition|edici[oó]n|mono|stereo|est[eé]reo|promo(tional)?|limited|bonus|digital|original)\b/i;
/** Text in brackets that says which version. In a crate that is still the same song; among the tracks I keep, it is not. */
const VERSION = /\b(version|versi[oó]n|remix(es)?|mix|mixes|edit|instrumental|live|en vivo|ao vivo|demo|dub|extended|vocal|acapella|a cappella|feat|ft|featuring|with|con)\b/i;
/** Text in brackets that tells two records apart: "(Vol. 2)", "(II)", "(1974)". */
const PART = /\d|^\s*[ivx]+\s*$|\b(vol|volume|volumen|part|parte|pt)\b/i;
const TAIL = /\s+(re ?mastered|remaster|ep|e p|lp|single|mono|stereo)$/, VERSION_TAIL = /\s+(remix|remixes|instrumental)$/, FEAT = /\s+(feat|ft|featuring) .+$/;
/** The two halves of one long song. On a single that is still one song. On an album, "Part 2" is another album. */
const HALVES = /\s+(parts?|partes?|pts?)( (\d+|i{1,3}|iv|v|one|two|uno|dos|and|y|e|a|b))+$/;
const ARTICLE = /^(the|a|an|el|la|los|las|lo|le|les|o|os|as|il|der|die|das) (?=\S)/;

/** Names that many different records have. They say nothing about the song. */
const NAMELESS = new Set(['', 'untitled', 'no title', 'sin titulo', 'sin nombre', 'sem titulo', 'sans titre', 'ohne titel', 'unknown', 'st', 's t', 'self titled', 'demo', 'demo tape', 'promo', 'sampler', 'test pressing', 'white label', 'intro', 'instrumental']);
const joined = (s: string): string => s.replace(/ /g, '');
type How = { /** tell a remix or an instrumental from the song itself */ versions?: boolean; /** this title is on a single */ single?: boolean };
/** One song name in its plainest form, or null when it does not name a song. */
export function songKey(title: string, { versions = false, single = false }: How = {}): string | null {
  const bare = title.replace(/\s*[([{]([^)\]}]*)[)\]}]/g, (all, inside: string) => (COPY.test(inside) || (!versions && (VERSION.test(inside) || !PART.test(inside))) ? ' ' : all));
  let s = normal(bare) || normal(title);
  for (let was = ''; was !== s;) { was = s; s = s.replace(TAIL, ''); if (!versions) s = s.replace(VERSION_TAIL, '').replace(FEAT, ''); if (single) s = s.replace(HALVES, ''); }
  if (NAMELESS.has(s)) return null;
  return joined(s.replace(ARTICLE, ''));
}
/** The songs a record's title names. A 45 is called "Side A / Side B" on Discogs, a title in two alphabets "真赤な太陽 = Makka Na Taiyo", an album just has its own name. */
export function songsOf(title: string, single = false): string[] {
  const sides = title.split(/\s+[/=]\s+/);
  return [...new Set([title, ...(sides.length > 1 ? sides : [])].map((t) => songKey(t, { single })).filter((s): s is string => s !== null))];
}

const JOINED = /\s*(?:,|;|\/|\+|&|=|\bfeat(?:uring)?\b\.?|\bft\b\.?|\bvs\b\.?|\bwith\b|\band\b|\by\b|\be\b|\bcon\b|\bcom\b|\bavec\b|\bund\b|\bet\b)\s*/i;
/** "Y Su Orquesta" is on half the records of the 1950s, so it cannot tell that two of them are by the same person. */
const BACKING = /^((su|sus|his|her|their|the|la|el|seu|sua|seus|son|ses|sein|seine) )?(gran |great |big |all )?(orquesta|orquestra|orchestra|orchestre|orchester|orkester|conjunto|combo|bands?|banda|grupo|group|groupe|trio|cuarteto|quartet|quartett|quinteto|quintet|sexteto|sextet|septeto|septet|ensemble|coro|coros|choir|chorus|friends|amigos|others|otros|co|company|stars|rhythm|ritmo|marimba|mariachi|soloists|strings)$/;
/** Everyone in a credit, so "Los Silvertones Y Carlos Martinez" still counts as Los Silvertones. The whole credit is in there too. */
export function namesIn(credit: string): string[] {
  const clean = (s: string) => normal(s.replace(/\s\(\d{1,3}\)/g, '').replace(/\*/g, '')).replace(ARTICLE, '');
  return [...new Set([clean(credit), ...credit.split(JOINED).map(clean).filter((n) => n.length > 1 && !BACKING.test(n))])];
}

/** At most `max` letters changed, added or left out, from places i and j on. */
function within(a: string, b: string, max: number, i = 0, j = 0): boolean {
  while (i < a.length && j < b.length && a[i] === b[j]) { i++; j++; }
  const x = a.length - i, y = b.length - j;
  if (!x || !y) return x + y <= max;
  if (!max || Math.abs(x - y) > max) return false;
  return within(a, b, max - 1, i + 1, j + 1) || within(a, b, max - 1, i + 1, j) || within(a, b, max - 1, i, j + 1);
}
/** Which letters a title has, as bits. Titles that differ by two letters differ in four of them at most, so this rules out nearly all pairs at once. */
const letters = (s: string): number => { let m = 0; for (let i = 0; i < s.length; i++) m |= 1 << (s.charCodeAt(i) % 31); return m; };
const bits = (n: number): number => { let c = 0; for (let x = n; x; x &= x - 1) c++; return c; };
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

/** The same song by the same people, told apart by version. For the tracks I keep in my own crates. */
export function sameSong(a: { title: string; artist: string }, b: { title: string; artist: string }): boolean {
  const x = songKey(a.title, { versions: true }), y = songKey(b.title, { versions: true });
  return x !== null && y !== null && sameTitle(x, y) && meet(namesIn(a.artist), namesIn(b.artist));
}

type Songlike = Pick<RawCard, 'id' | 'title' | 'artist'> & Partial<Pick<RawCard, 'masterId' | 'rawArtist' | 'formats'>>;
type Told = { songs: string[]; who: string[] };
const told = new WeakMap<Songlike, Told>();
function read(c: Songlike): Told {
  let t = told.get(c);
  if (!t) { t = { songs: songsOf(c.title, c.formats?.some((f) => /^(7"|single|maxi-single|shellac|45 rpm|78 rpm)$/i.test(f))), who: namesIn(c.rawArtist || c.artist) }; told.set(c, t); }
  return t;
}
/** Credits that are nobody in particular. Their titles have to be equal to the letter. */
const NOBODY = new Set(['various', 'various artists', 'unknown artist', 'no artist', 'anonymous', 'varios', 'artistes varies', 'traditional']);

/** The first letters of what tells an artist apart: "Orquesta Aragón" starts with "arag". */
const start = (name: string): string => joined(name.replace(/^((gran|super|orquesta|orquestra|orchestra|orchestre|conjunto|grupo|groupe|group|banda|combo|trio|cuarteto|quinteto|sexteto|septeto|coro|los|las|the|dj|mc) )+/, '')).slice(0, 4);

/** Remembers which songs are already there. */
export class Songs {
  private ids = new Set<number>();
  private masters = new Set<number>();
  private songs = new Map<string, string[][]>();
  private long = new Map<string, { song: string; numbers: string; letters: number; who: string[] }[]>(); // long titles, by how the artist's name starts, to find the ones that differ by a letter
  constructor(cards: Iterable<Songlike> = []) { for (const c of cards) this.add(c); }

  has(c: Songlike): boolean {
    if (this.ids.has(c.id) || (c.masterId && this.masters.has(c.masterId))) return true;
    const { songs, who } = read(c);
    return songs.some((s) => this.songs.get(s)?.some((others) => meet(who, others)))
      || songs.some((s) => {
        if (s.length < 10) return false;
        const n = digits(s), l = letters(s);
        return who.some((w) => this.long.get(start(w))?.some((x) => bits(x.letters ^ l) <= 4 && x.numbers === n && sameTitle(s, x.song) && meet(who, x.who)));
      });
  }
  add(c: Songlike): void {
    this.ids.add(c.id); if (c.masterId) this.masters.add(c.masterId);
    const { songs, who } = read(c), push = <T>(m: Map<string, T[]>, k: string, v: T) => { const l = m.get(k); if (l) l.push(v); else m.set(k, [v]); };
    for (const s of songs) { push(this.songs, s, who); if (s.length >= 10) for (const w of who) if (!NOBODY.has(w)) push(this.long, start(w), { song: s, numbers: digits(s), letters: letters(s), who }); }
  }
  /** True when it was new, and is now remembered. */
  take(c: Songlike): boolean { if (this.has(c)) return false; this.add(c); return true; }
  get size(): number { return this.ids.size; }
}

/** Which copy to show: one with a cover, then the oldest pressing, then the one most people have. */
const better = (a: RawCard, b: RawCard): number =>
  Number(b.cover !== null) - Number(a.cover !== null) || (a.year ?? 9999) - (b.year ?? 9999) || (b.rarity.have ?? -1) - (a.rarity.have ?? -1) || a.id - b.id;

/** Every song once, each as its best copy. */
export function withoutRepeats<T extends { card: RawCard }>(pool: readonly T[]): T[] {
  const seen = new Songs();
  return [...pool].sort((a, b) => better(a.card, b.card)).filter((c) => seen.take(c.card));
}
