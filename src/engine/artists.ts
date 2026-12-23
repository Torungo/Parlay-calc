/** "Artists from here": MusicBrainz knows where people are from, Discogs knows their records. Fills up in the background while someone polls. */
import type { Country } from '@shared/countries';
import type { Crate, Filters, ReleaseCard } from '@shared/types';
import { ApiFailure } from './errors';
import { cached, type Ctx, isOutage, newCtx, staleNotice, TTL } from './cache';
import { cleanName, type RawCard, toCard } from './discogs';
import { CRATE_SIZE, dealt, digKey, savedCrate, saveCrate, SPARSE, widenOptions } from './dig';
import { INTERACTIVE, isAbort, PROGRESSIVE } from './queue';
import { bias, decadeRange, matches, pickCards, rngFrom, type Rng, shuffle } from './sample';
import { type Page, rangeWorks, readPage, searchParams } from './search';
import { Songs, withoutRepeats } from './songs';
import { discogs, musicbrainz, requireToken } from './upstream';

type Obj = Record<string, unknown>;
const obj = (v: unknown): Obj => (v !== null && typeof v === 'object' ? (v as Obj) : {});
const list = (v: unknown): Obj[] => (Array.isArray(v) ? v.map(obj) : []);

// ---------- MusicBrainz ----------
export type MbArtist = { id: string; begin: number | null };
type MbPage = { count: number; artists: MbArtist[] };

export function readArtists(v: unknown): MbPage {
  const o = obj(v);
  if (!Array.isArray(o.artists)) throw new ApiFailure('upstream', 'MusicBrainz sent an answer we could not read.');
  return {
    count: Number(o.count) || 0,
    artists: list(o.artists).flatMap((a) => {
      if (typeof a.id !== 'string' || !/^[0-9a-f-]{36}$/i.test(a.id)) return [];
      const begin = /^\d{4}/.exec(String(obj(a['life-span']).begin ?? ''));
      return [{ id: a.id, begin: begin ? Number(begin[0]) : null }];
    }),
  };
}
const GENRE_TAGS: Record<string, string[]> = {
  'Folk, World, & Country': ['folk', 'world', 'traditional', 'country'], 'Funk / Soul': ['funk', 'soul', 'disco'], 'Hip Hop': ['hip hop', 'hip-hop', 'rap'], Latin: ['latin', 'salsa', 'cumbia', 'bolero'],
  'Stage & Screen': ['soundtrack', 'film score'], 'Brass & Military': ['brass', 'brass band', 'marching band'], "Children's": ["children's music"], 'Non-Music': ['spoken word', 'comedy'], Electronic: ['electronic', 'house', 'techno'],
};
/** Tags only decide who is looked up first. They never exclude anyone. */
export function tagQuery(f: Pick<Filters, 'genre'>): string | null {
  const tags = f.genre ? GENRE_TAGS[f.genre] ?? [f.genre.toLowerCase()] : [];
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
export function discogsLink(v: unknown): number | null {
  for (const r of list(obj(v).relations)) {
    const m = r.type === 'discogs' && r.ended !== true ? /discogs\.com\/(?:[a-z]{2}\/)?artist\/(\d+)/i.exec(String(obj(r.url).resource ?? '')) : null;
    if (m) return Number(m[1]);
  }
  return null;
}
type Identity = { id: number; name: string };
/** Only through MusicBrainz' own link to Discogs. A matching name proves nothing: Discogs has dozens of John Smiths. */
async function identify(a: MbArtist, ctx: Ctx): Promise<Identity | null> {
  const link = await cached(`mb-link:1:${a.id}`, 'musicbrainz', null, TTL.musicbrainz, ctx, async () => {
    try { return { discogs: discogsLink(await musicbrainz(`/ws/2/artist/${a.id}`, { inc: 'url-rels' }, ctx)) }; }
    catch (e) { if (e instanceof ApiFailure && e.code === 'not_found') return { discogs: null }; throw e; }
  });
  if (link.discogs === null) return null;
  const id = link.discogs, who = await cached(`artist:2:${id}`, 'artist', null, TTL.release, ctx, async () => {
    try { const o = obj(await discogs(`/artists/${id}`, {}, ctx)); return { name: typeof o.name === 'string' ? o.name.trim() : '' }; }
    catch (e) { if (e instanceof ApiFailure && e.code === 'not_found') return { name: '' }; throw e; }
  });
  return who.name ? { id, name: who.name } : null;
}

const plain = (s: string) => s.toLowerCase().normalize('NFC').replace(/\s+/g, ' ').trim();
/** Discogs names are unique, number included, so a credit that is exactly this name can only be this artist. "Earth, Wind & Fire" is not Earth. */
export const soleCredit = (rawArtist: string, name: string): boolean => plain(rawArtist) !== '' && plain(rawArtist) === plain(name);

type Discography = { releases: number[]; masters: number[]; pages: number };
export function readDiscography(v: unknown): Discography {
  const o = obj(v), main = list(o.releases).filter((r) => r.role === 'Main'), ids = (rs: Obj[], k: string) => rs.map((r) => Number(r[k])).filter((n) => Number.isSafeInteger(n) && n > 0);
  return { releases: [...ids(main.filter((r) => r.type !== 'master'), 'id'), ...ids(main, 'main_release')], masters: ids(main.filter((r) => r.type === 'master'), 'id'), pages: Number(obj(o.pagination).pages) || 1 };
}
const DISCOGRAPHY_PAGES = 3;

/**
 * This artist's records inside the filters, from anywhere in the world. Null when there is no Discogs link to go by.
 * Joint credits and name variations ("J. Smith*") are looked up by id in the artist's own discography; what is not there is dropped.
 */
export async function recordsBy(a: MbArtist, f: Filters, ctx: Ctx): Promise<RawCard[] | null> {
  const who = await identify(a, ctx);
  if (!who) return null;
  const q = { country: null, genre: f.genre, year: f.decade === null ? null : decadeRange(f.decade) };
  const params = { ...searchParams(q.year !== null && !(await rangeWorks(ctx)) ? { ...q, year: null } : q, 1, null), artist: cleanName(who.name) };
  const page = await cached<Page>(`artist-search:1:${JSON.stringify(params)}`, 'search', null, TTL.search, ctx, async () => readPage(await discogs('/database/search', params, ctx)));
  const found = page.cards.filter((x) => matches(x, q)), sure = new Set(found.filter((x) => soleCredit(x.rawArtist, who.name)));
  for (let p = 1, last = 1; p <= last && sure.size < found.length; p++) {
    const d = await cached<Discography>(`discography:1:${who.id}:${p}`, 'artist', null, TTL.release, ctx, async () => {
      try { return readDiscography(await discogs(`/artists/${who.id}/releases`, { per_page: '100', page: String(p) }, ctx)); }
      catch (e) { if (e instanceof ApiFailure && e.code === 'not_found') return { releases: [], masters: [], pages: 1 }; throw e; }
    });
    last = Math.min(DISCOGRAPHY_PAGES, d.pages);
    for (const x of found) if (d.releases.includes(x.id) || (x.masterId !== null && d.masters.includes(x.masterId))) sure.add(x);
  }
  return [...sure];
}

// ---------- The growing crate ----------
const PER_ARTIST = 5, MAX_ARTISTS = 40, AT_ONCE = 3, IDLE_MS = 15_000, KEEP_MS = 30 * 60_000, FIRST_WAIT_MS = 6_000;
class ArtistDig {
  crate: Crate;
  lastPoll = performance.now();
  error: unknown = null;
  private running = false;
  private spare: ReleaseCard[] = [];
  /** Every song found so far, on show or in reserve. */
  private songs = new Songs();
  private checked = 0;
  private known = 0;
  private unlinked = 0;
  private outages = 0;
  private outage: ApiFailure | null = null;
  private ctx: Ctx = newCtx(INTERACTIVE);
  private source: AsyncGenerator<MbArtist>;
  private listeners = new Set<() => void>();

  constructor(private c: Country, private f: Filters, digId: string) {
    this.crate = { digId, countryId: c.id, filters: f, cards: [], total: null, totalExact: false, searched: [], sparse: false, widen: [], pending: true, artists: { checked: 0, known: 0 }, notice: null, repeats: null, fromCache: false };
    this.source = candidates(c, f, rngFrom(digId), this.ctx, (n) => { this.known = n; this.update(); });
  }
  /** Matching records already found but not on show, for a quick random pull. */
  leftovers(c: Country, f: Filters): ReleaseCard[] { return this.c.id === c.id && this.f.genre === f.genre && this.f.decade === f.decade ? this.spare.filter((s) => !this.crate.cards.some((x) => x.id === s.id)) : []; }
  touch() { this.lastPoll = performance.now(); if (this.crate.pending && !this.running) { this.running = true; void this.work(); } }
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
        if (performance.now() - this.lastPoll > IDLE_MS) return; // nobody is looking; a later poll picks up here
        if (this.checked >= MAX_ARTISTS || this.crate.cards.length >= CRATE_SIZE || this.outages >= 4) return this.finish();
        const next = await this.source.next();
        if (next.done) { this.exhausted = true; return; }
        try {
          const cards = await recordsBy(next.value, this.f, this.ctx);
          if (cards) this.add(cards, next.value.id); else this.unlinked++;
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
    if (!this.crate.pending) return;
    const fresh = withoutRepeats(cards.map((card) => ({ card }))).map((c) => c.card).filter((c) => this.songs.take(c));
    if (!fresh.length) return;
    // Added at the end only, so the crate does not reshuffle under your fingers.
    const top = pickCards(fresh.map((card) => ({ card, weight: 1 })), Math.min(PER_ARTIST, CRATE_SIZE - this.crate.cards.length), bias(this.f.rarity), rngFrom(this.crate.digId + artistId), dealt);
    for (const c of top) dealt.add(c);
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
      : sparse && this.checked < known ? `So far ${rest}. Dig again to check others.` : staleNotice(this.ctx, 'A music service');
    const skipped = this.unlinked ? `${this.unlinked.toLocaleString('en')} of the ${this.checked.toLocaleString('en')} artists checked ${this.unlinked === 1 ? 'was' : 'were'} skipped, because MusicBrainz has no link to their Discogs page.` : null;
    this.crate = { ...this.crate, cards, sparse, widen: sparse ? widenOptions(this.c, this.f) : [], notice: [notice, skipped].filter(Boolean).join(' ') || null, pending: false, fromCache: this.ctx.network === 0 };
    this.update();
    if (!this.outage && !this.error && !this.ctx.stale) saveCrate(this.crate);
  }
}

const digs = new Map<string, ArtistDig>();
function sweep() { for (const [id, d] of digs) if (performance.now() - d.lastPoll > KEEP_MS) digs.delete(id); }

export async function digArtists(c: Country, f: Filters, seed: number, signal?: AbortSignal): Promise<Crate> {
  requireToken();
  sweep();
  const digId = await digKey(c.id, f, seed), saved = await savedCrate(digId);
  if (saved) return { ...saved, widen: saved.sparse ? widenOptions(c, f) : [] };
  let d = digs.get(digId);
  if (!d) {
    for (const other of digs.values()) other.lastPoll = Math.min(other.lastPoll, performance.now() - IDLE_MS - 1); // only the crate on screen keeps working
    digs.set(digId, d = new ArtistDig(c, f, digId));
  }
  d.touch();
  await d.first(signal);
  if (d.error) { digs.delete(digId); throw d.error; }
  return d.crate;
}
export async function digProgress(digId: string): Promise<Crate> {
  sweep();
  const d = digs.get(digId);
  if (d) { d.touch(); if (d.error) { digs.delete(digId); throw d.error; } return d.crate; }
  const saved = await savedCrate(digId);
  if (!saved) throw new ApiFailure('not_found', 'That crate is gone. Dig again for a new one.');
  return saved;
}

/** One random record by someone from this country. */
export async function randomByArtist(c: Country, f: Filters, seed: string, ctx: Ctx, tries = 12): Promise<ReleaseCard | null> {
  const rng = rngFrom(seed);
  // Looking up a new artist takes a second or more each, so first use what the current crate turned up but had no room for.
  const extra = [...digs.values()].flatMap((d) => d.leftovers(c, f));
  if (extra.length) return pickCards(extra.map((x) => ({ card: { ...x, masterId: null, rawArtist: '' }, weight: 1 })), 1, bias(f.rarity), rng, dealt).map(toCard)[0];
  let n = 0;
  for await (const a of candidates(c, f, rng, ctx, () => {})) {
    if (n++ >= tries) break;
    try {
      const cards = await recordsBy(a, f, ctx);
      if (cards?.length) return toCard(pickCards(cards.map((card) => ({ card, weight: 1 })), 1, bias(f.rarity), rng, dealt)[0]);
    } catch (e) { if (isAbort(e) || !isOutage(e) || n >= tries) throw e; }
  }
  return null;
}
