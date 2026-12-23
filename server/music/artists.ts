/** "Artists from here": MusicBrainz knows where people are from, Discogs knows their records. Fills up in the background while someone polls. */
import type { Country } from '../../shared/countries';
import type { Crate, Filters, ReleaseCard } from '../../shared/types';
import { HttpError } from '../lib/http';
import { cached, type Ctx, isOutage, newCtx, TTL } from './cache';
import { cleanName, type RawCard, toCard } from './discogs';
import { CRATE_SIZE, digKey, savedCrate, saveCrate, SPARSE, widenOptions } from './dig';
import { INTERACTIVE, isAbort, PROGRESSIVE } from './queue';
import { bias, decadeRange, matches, pickCards, rngFrom, type Rng, shuffle } from './sample';
import { caps, namesFor, type Page, readPage, searchParams } from './search';
import { discogs, musicbrainz, requireToken } from './upstream';

type Obj = Record<string, unknown>;
const obj = (v: unknown): Obj => (v !== null && typeof v === 'object' ? (v as Obj) : {});
const list = (v: unknown): Obj[] => (Array.isArray(v) ? v.map(obj) : []);

// ---------- MusicBrainz ----------
export type MbArtist = { id: string; /** Latin-script name, only used when there is no Discogs link */ latin: string | null; begin: number | null };
type MbPage = { count: number; artists: MbArtist[] };
const isLatin = (s: string) => /\p{Script=Latin}/u.test(s) && !/[^\p{Script=Latin}\p{Script=Common}\p{Script=Inherited}]/u.test(s);

export function readArtists(v: unknown): MbPage {
  const o = obj(v);
  if (!Array.isArray(o.artists)) throw new HttpError(502, 'upstream', 'MusicBrainz sent an answer we could not read.');
  return {
    count: Number(o.count) || 0,
    artists: list(o.artists).flatMap((a) => {
      if (typeof a.id !== 'string' || !/^[0-9a-f-]{36}$/i.test(a.id) || typeof a.name !== 'string') return [];
      const names = [a.name, ...list(a.aliases).sort((x, y) => Number(y.primary === true) - Number(x.primary === true)).map((x) => x.name)];
      const begin = /^\d{4}/.exec(String(obj(a['life-span']).begin ?? ''));
      return [{ id: a.id, latin: names.find((n): n is string => typeof n === 'string' && isLatin(n)) ?? null, begin: begin ? Number(begin[0]) : null }];
    }),
  };
}
const GENRE_TAGS: Record<string, string[]> = {
  'Folk, World, & Country': ['folk', 'world', 'traditional', 'country'], 'Funk / Soul': ['funk', 'soul', 'disco'], 'Hip Hop': ['hip hop', 'hip-hop', 'rap'], Latin: ['latin', 'salsa', 'cumbia', 'bolero'],
  'Stage & Screen': ['soundtrack', 'film score'], 'Brass & Military': ['brass', 'brass band', 'marching band'], "Children's": ["children's music"], 'Non-Music': ['spoken word', 'comedy'], Electronic: ['electronic', 'house', 'techno'],
};
/** Tags only decide who is looked up first. They never exclude anyone. */
export function tagQuery(f: Pick<Filters, 'genre' | 'style'>): string | null {
  const tags = [...(f.style ? [f.style.toLowerCase()] : []), ...(f.genre ? GENRE_TAGS[f.genre] ?? [f.genre.toLowerCase()] : [])];
  return tags.length ? `(${[...new Set(tags)].map((t) => `tag:"${t.replace(/["\\]/g, '')}"`).join(' OR ')})` : null;
}
function artistPage(c: Country, tags: string | null, offset: number, ctx: Ctx): Promise<MbPage> {
  const query = `country:${c.id}${tags ? ` AND ${tags}` : ''}`;
  return cached(`mb:1:${query}:${offset}`, 'musicbrainz', c.id, TTL.musicbrainz, ctx, async () => readArtists(await musicbrainz('/ws/2/artist', { query, limit: '100', offset: String(offset) }, ctx)));
}
/** Artists worth looking up, best guesses first, never the same one twice. */
export async function* candidates(c: Country, f: Filters, rng: Rng, ctx: Ctx, onKnown: (n: number) => void): AsyncGenerator<MbArtist> {
  const seen = new Set<string>();
  // Someone born after the decade cannot have recorded in it, but dates can be wrong: last, not left out.
  const late = (a: MbArtist) => Number(f.decade !== null && a.begin !== null && a.begin > f.decade + 9);
  const order = (as: MbArtist[]) => shuffle(as, rng).sort((a, b) => late(a) - late(b)).filter((a) => !seen.has(a.id) && seen.add(a.id));
  const tags = tagQuery(f), everyone = artistPage(c, null, 0, ctx);
  everyone.then((p) => onKnown(p.count), () => {});
  if (tags) yield* order((await artistPage(c, tags, 0, ctx)).artists);
  const first = await everyone;
  onKnown(first.count);
  const pages = shuffle(Array.from({ length: Math.ceil(first.count / 100) }, (_, i) => i), rng);
  for (const p of pages) yield* order((p === 0 ? first : await artistPage(c, null, p * 100, ctx)).artists);
}

// ---------- To Discogs ----------
type Identity = { name: string; variations: string[]; /** found by name only, so it needs more proof */ unsure: boolean };
export function discogsLink(v: unknown): number | null {
  for (const r of list(obj(v).relations)) {
    const m = r.type === 'discogs' && r.ended !== true ? /discogs\.com\/(?:[a-z]{2}\/)?artist\/(\d+)/i.exec(String(obj(r.url).resource ?? '')) : null;
    if (m) return Number(m[1]);
  }
  return null;
}
async function identify(a: MbArtist, ctx: Ctx): Promise<Identity | null> {
  const link = await cached(`mb-link:1:${a.id}`, 'musicbrainz', null, TTL.musicbrainz, ctx, async () => {
    try { return { discogs: discogsLink(await musicbrainz(`/ws/2/artist/${a.id}`, { inc: 'url-rels' }, ctx)) }; }
    catch (e) { if (e instanceof HttpError && e.code === 'not_found') return { discogs: null }; throw e; }
  });
  if (link.discogs === null) return a.latin ? { name: a.latin, variations: [], unsure: true } : null;
  const who = await cached(`artist:1:${link.discogs}`, 'artist', null, TTL.release, ctx, async () => {
    try {
      const o = obj(await discogs(`/artists/${link.discogs}`, {}, ctx));
      return { name: typeof o.name === 'string' ? o.name.trim() : '', variations: Array.isArray(o.namevariations) ? o.namevariations.filter((n): n is string => typeof n === 'string') : [] };
    } catch (e) { if (e instanceof HttpError && e.code === 'not_found') return { name: '', variations: [] }; throw e; }
  });
  return who.name ? { ...who, unsure: false } : null;
}

const plain = (s: string) => s.toLowerCase().normalize('NFC').replace(/\s+/g, ' ').trim();
const SEPARATOR = String.raw`\s*[,&/+;]\s*|\s+(?:feat\.?|featuring|ft\.?|vs\.?|with|meets|presents)\s+`;
/**
 * Is this artist one of the names on the record? Works on the raw text, where "John Smith (3)" keeps its number,
 * so another John Smith never passes. "Mulatu*" is Discogs' mark for a name variation and is checked against the known variations.
 */
export function belongsTo(rawArtist: string, who: Pick<Identity, 'name' | 'variations'>): boolean {
  const raw = plain(rawArtist);
  const onIt = (name: string) => {
    const n = plain(name);
    return n !== '' && new RegExp(`(?:^|${SEPARATOR})${n.replace(/[.*+?^${}()|[\]\\]/g, '\\$&')}(?=$|${SEPARATOR})`, 'u').test(raw);
  };
  return onIt(who.name) || (raw.includes('*') && who.variations.some((v) => onIt(`${v}*`)));
}

/** This artist's records inside the filters, from anywhere in the world. */
export async function recordsBy(a: MbArtist, c: Country, f: Filters, ctx: Ctx): Promise<RawCard[]> {
  const who = await identify(a, ctx);
  if (!who) return [];
  const q = { country: null, genre: f.genre, style: f.style, year: f.decade === null ? null : decadeRange(f.decade) };
  const params = { ...searchParams(caps().range === false ? { ...q, year: null } : q, 1, null), artist: cleanName(who.name) };
  const page = await cached<Page>(`artist-search:1:${JSON.stringify(params)}`, 'search', null, TTL.search, ctx, async () => readPage(await discogs('/database/search', params, ctx)));
  const cards = page.cards.filter((x) => matches(x, q) && belongsTo(x.rawArtist, who));
  if (!who.unsure) return cards;
  // Found by name only: it has to be somebody who released a record in this country.
  const home = new Set(namesFor(c, null).map((n) => n.name));
  return cards.some((x) => home.has(x.country)) ? cards : [];
}

// ---------- The growing crate ----------
const PER_ARTIST = 5, MAX_ARTISTS = 40, AT_ONCE = 3, IDLE_MS = 15_000, KEEP_MS = 30 * 60_000, FIRST_WAIT_MS = 6_000;
class ArtistDig {
  crate: Crate;
  lastPoll = Date.now();
  error: unknown = null;
  private running = false;
  private spare: ReleaseCard[] = [];
  private checked = 0;
  private known = 0;
  private outages = 0;
  private outage: HttpError | null = null;
  private ctx: Ctx = newCtx(INTERACTIVE);
  private source: AsyncGenerator<MbArtist>;
  private listeners = new Set<() => void>();

  constructor(private c: Country, private f: Filters, digId: string) {
    this.crate = { digId, countryId: c.id, filters: f, cards: [], total: null, totalExact: false, searched: [], sparse: false, widen: [], pending: true, artists: { checked: 0, known: 0 }, notice: null, fromCache: false };
    this.source = candidates(c, f, rngFrom(digId), this.ctx, (n) => { this.known = n; this.update(); });
  }
  /** Matching records already found but not on show, for a quick random pull. */
  leftovers(c: Country, f: Filters): ReleaseCard[] { return this.c.id === c.id && this.f.genre === f.genre && this.f.style === f.style && this.f.decade === f.decade ? this.spare.filter((s) => !this.crate.cards.some((x) => x.id === s.id)) : []; }
  touch() { this.lastPoll = Date.now(); if (this.crate.pending && !this.running) { this.running = true; void this.work(); } }
  private update() { this.crate = { ...this.crate, artists: { checked: this.checked, known: Math.max(this.known, this.checked) } }; for (const l of [...this.listeners]) l(); }

  /** Resolves with the first records, when finished, or after a few seconds. */
  first(signal?: AbortSignal): Promise<void> {
    return new Promise((done) => {
      const end = () => { clearTimeout(t); this.listeners.delete(look); signal?.removeEventListener('abort', end); done(); };
      const look = () => { if (this.crate.cards.length || !this.crate.pending) end(); };
      const t = setTimeout(end, FIRST_WAIT_MS);
      this.listeners.add(look); signal?.addEventListener('abort', end); look();
    });
  }

  private async work(): Promise<void> {
    const lane = async () => {
      while (this.crate.pending) {
        if (Date.now() - this.lastPoll > IDLE_MS) return; // nobody is looking; a later poll picks up here
        if (this.checked >= MAX_ARTISTS || this.crate.cards.length >= CRATE_SIZE || this.outages >= 4) return this.finish();
        const next = await this.source.next();
        if (next.done) { this.exhausted = true; return; }
        try {
          this.add(await recordsBy(next.value, this.c, this.f, this.ctx), next.value.id);
          this.outages = 0;
        } catch (e) { if (!isOutage(e)) throw e; this.outage = e; this.outages++; continue; }
        this.checked++;
        this.update();
      }
    };
    try { await Promise.all(Array.from({ length: AT_ONCE }, lane)); if (this.exhausted) this.finish(); }
    catch (e) { if (!isOutage(e)) this.error = e; else this.outage = e; this.finish(); }
    this.running = false;
  }
  private exhausted = false;

  private add(cards: RawCard[], artistId: string): void {
    const have = new Set([...this.crate.cards, ...this.spare].map((c) => c.id)), fresh = cards.filter((c) => !have.has(c.id));
    if (!fresh.length || !this.crate.pending) return;
    // Added at the end only, so the crate does not reshuffle under your fingers.
    const top = pickCards(fresh.map((card) => ({ card, weight: 1 })), Math.min(PER_ARTIST, CRATE_SIZE - this.crate.cards.length), bias(this.f.rarity), rngFrom(this.crate.digId + artistId));
    this.spare.push(...fresh.filter((c) => !top.includes(c)).map(toCard));
    this.crate = { ...this.crate, cards: [...this.crate.cards, ...top.map(toCard)] };
    this.ctx.priority = PROGRESSIVE; // the first records are on screen, so the rest can wait for anything more urgent
  }
  private finish(): void {
    if (!this.crate.pending) return;
    const cards = [...this.crate.cards, ...this.spare].slice(0, CRATE_SIZE), sparse = cards.length < SPARSE, known = Math.max(this.known, this.checked);
    if (this.outage && !cards.length && !this.checked) this.error ??= this.outage;
    const rest = `${this.checked.toLocaleString('en')} of ${known.toLocaleString('en')} artists were checked`;
    const notice = this.outage ? `${this.outage.message.split('.')[0].replace(/ right now$/, '')}, so ${rest}.`
      : !known ? `MusicBrainz lists no artists from ${this.c.name}.`
      : sparse && this.checked < known ? `So far ${rest}. Dig again to check others.` : this.ctx.stale ? 'Some of this comes from an earlier visit, because a service did not answer.' : null;
    this.crate = { ...this.crate, cards, sparse, widen: sparse ? widenOptions(this.c, this.f) : [], notice, pending: false, fromCache: this.ctx.network === 0 };
    this.update();
    if (!this.outage && !this.error && !this.ctx.stale) saveCrate(this.crate);
  }
}

const digs = new Map<string, ArtistDig>();
function sweep() { for (const [id, d] of digs) if (Date.now() - d.lastPoll > KEEP_MS) digs.delete(id); }

export async function digArtists(c: Country, f: Filters, seed: number, signal?: AbortSignal): Promise<Crate> {
  requireToken();
  sweep();
  const digId = digKey(c.id, f, seed), saved = savedCrate(digId);
  if (saved) return { ...saved, widen: saved.sparse ? widenOptions(c, f) : [] };
  let d = digs.get(digId);
  if (!d) {
    for (const other of digs.values()) other.lastPoll = Math.min(other.lastPoll, Date.now() - IDLE_MS - 1); // only the crate on screen keeps working
    digs.set(digId, d = new ArtistDig(c, f, digId));
  }
  d.touch();
  await d.first(signal);
  if (d.error) { digs.delete(digId); throw d.error; }
  return d.crate;
}
export function digProgress(digId: string): Crate {
  sweep();
  const d = digs.get(digId);
  if (d) { d.touch(); if (d.error) { digs.delete(digId); throw d.error; } return d.crate; }
  const saved = savedCrate(digId);
  if (!saved) throw new HttpError(404, 'not_found', 'That crate is gone. Dig again for a new one.');
  return saved;
}

/** One random record by someone from this country. */
export async function randomByArtist(c: Country, f: Filters, seed: string, ctx: Ctx, tries = 12): Promise<ReleaseCard | null> {
  const rng = rngFrom(seed);
  // Looking up a new artist takes a second or more each, so first use what the current crate turned up but had no room for.
  const extra = [...digs.values()].flatMap((d) => d.leftovers(c, f));
  if (extra.length) return pickCards(extra.map((x) => ({ card: { ...x, masterId: null, rawArtist: '' }, weight: 1 })), 1, bias(f.rarity), rng).map(toCard)[0];
  let n = 0;
  for await (const a of candidates(c, f, rng, ctx, () => {})) {
    if (n++ >= tries) break;
    try {
      const cards = await recordsBy(a, c, f, ctx);
      if (cards.length) return toCard(pickCards(cards.map((card) => ({ card, weight: 1 })), 1, bias(f.rarity), rng)[0]);
    } catch (e) { if (isAbort(e) || !isOutage(e) || n >= tries) throw e; }
  }
  return null;
}
