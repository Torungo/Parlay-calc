/**
 * No song twice.
 *
 * Discogs lists every pressing on its own: the first single, the reissue, the Peruvian one, the promo. In a crate that is the same song
 * again and again. So two records count as a repeat when they are versions of one Discogs master, or when the same artist has a song of the
 * same name on both. "Carmen / Old Buzzard" and "Carmen / Nueva York" share Carmen, so only one of them gets in.
 *
 * What stays: the same song played by somebody else, because that is another recording.
 */
import type { RawCard } from './discogs';
import { normal } from './match';

/** Text in brackets that says which copy this is. */
const COPY = /\b(re ?master(ed|izado)?|re ?issue|reedici[oó]n|re ?press(ing)?|deluxe|expanded|anniversary|edition|edici[oó]n|mono|stereo|est[eé]reo|promo(tional)?|limited|bonus|digital|original)\b/i;
/** Text in brackets that says which version. In a crate that is still the same song; among the tracks I keep, it is not. */
const VERSION = /\b(version|versi[oó]n|remix(es)?|mix|mixes|edit|instrumental|live|en vivo|ao vivo|demo|dub|extended|vocal|acapella|a cappella|feat|ft|featuring|with|con)\b/i;
/** Text in brackets that tells two records apart: "(Vol. 2)", "(II)", "(1974)". */
const PART = /\d|^\s*[ivx]+\s*$|\b(vol|volume|volumen|part|parte|pt)\b/i;
const TAIL = /\s+(re ?mastered|remaster|ep|e p|lp|single|mono|stereo)$/, VERSION_TAIL = /\s+(remix|remixes)$/;

/** Names that many different records have. They say nothing about the song. */
const NAMELESS = new Set(['', 'untitled', 'no title', 'sin titulo', 'sin nombre', 'sem titulo', 'sans titre', 'ohne titel', 'unknown', 'st', 's t', 'self titled', 'demo', 'demo tape', 'promo', 'sampler', 'test pressing', 'white label', 'intro', 'instrumental']);
/** One song name in its plainest form, or null when it does not name a song. `versions`: tell a remix or an instrumental from the song itself. */
export function songKey(title: string, versions = false): string | null {
  const bare = title.replace(/\s*[([{]([^)\]}]*)[)\]}]/g, (all, inside: string) => (COPY.test(inside) || (!versions && (VERSION.test(inside) || !PART.test(inside))) ? ' ' : all));
  let s = normal(bare) || normal(title);
  while (TAIL.test(s) || (!versions && VERSION_TAIL.test(s))) s = s.replace(TAIL, '').replace(versions ? TAIL : VERSION_TAIL, '');
  s = s.replace(/^(the|a|an) (?=\S)/, '');
  return NAMELESS.has(s) ? null : s;
}
/** The songs a record's title names. A 45 is called "Side A / Side B" on Discogs, an album just has its own name. */
export const songsOf = (title: string): string[] => [...new Set([title, ...(title.includes(' / ') ? title.split(' / ') : [])].map((t) => songKey(t)).filter((s): s is string => s !== null))];

const JOINED = /\s*(?:,|;|\/|\+|&|\bfeat(?:uring)?\b\.?|\bft\b\.?|\bvs\b\.?|\bwith\b|\band\b|\by\b|\be\b|\bcon\b|\bcom\b|\bavec\b|\bund\b|\bet\b)\s*/i;
/** "Y Su Orquesta" is on half the records of the 1950s, so it cannot tell that two of them are by the same person. */
const BACKING = /^((su|sus|his|her|their|the|la|el|seu|sua|seus|son|ses|sein|seine) )?(gran |great |big |all )?(orquesta|orquestra|orchestra|orchestre|orchester|orkester|conjunto|combo|bands?|banda|grupo|group|groupe|trio|cuarteto|quartet|quartett|quinteto|quintet|sexteto|sextet|septeto|septet|ensemble|coro|coros|choir|chorus|friends|amigos|others|otros|co|company|stars|rhythm|ritmo|marimba|mariachi|soloists|strings)$/;
/** Everyone in a credit, so "Los Silvertones Y Carlos Martinez" still counts as Los Silvertones. The whole credit is in there too. */
export function namesIn(credit: string): Set<string> {
  const clean = (s: string) => normal(s.replace(/\s\(\d{1,3}\)/g, '').replace(/\*/g, '')).replace(/^(the|los|las|el|la|os|as|les|le) (?=\S)/, '');
  const whole = clean(credit);
  return new Set([whole, ...credit.split(JOINED).map(clean).filter((n) => n.length > 1 && !BACKING.test(n))]);
}
const meet = (a: Set<string>, b: Set<string>): boolean => { for (const x of a) if (b.has(x)) return true; return false; };
/** The same song by the same people, told apart by version. For the tracks I keep in my own crates. */
export function sameSong(a: { title: string; artist: string }, b: { title: string; artist: string }): boolean {
  const x = songKey(a.title, true);
  return x !== null && x === songKey(b.title, true) && meet(namesIn(a.artist), namesIn(b.artist));
}

type Songlike = Pick<RawCard, 'id' | 'title' | 'artist'> & Partial<Pick<RawCard, 'masterId' | 'rawArtist'>>;
/** Remembers which songs are already there. */
export class Songs {
  private ids = new Set<number>();
  private masters = new Set<number>();
  private songs = new Map<string, Set<string>[]>();
  constructor(cards: Iterable<Songlike> = []) { for (const c of cards) this.add(c); }

  has(c: Songlike): boolean {
    if (this.ids.has(c.id) || (c.masterId && this.masters.has(c.masterId))) return true;
    const who = namesIn(c.rawArtist || c.artist);
    return songsOf(c.title).some((s) => this.songs.get(s)?.some((others) => meet(who, others)));
  }
  add(c: Songlike): void {
    this.ids.add(c.id); if (c.masterId) this.masters.add(c.masterId);
    const who = namesIn(c.rawArtist || c.artist);
    for (const s of songsOf(c.title)) { const l = this.songs.get(s); if (l) l.push(who); else this.songs.set(s, [who]); }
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
