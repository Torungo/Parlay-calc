/** Records per country for the map. Answers at once with what is known; one background worker fills in the rest. */
import { BASELINE, COUNTRIES, type Country, DISCOGS_DATE, DISCOGS_TOTALS } from '../../shared/countries';
import type { Counts, Filters } from '../../shared/types';
import { isOutage, newCtx } from './cache';
import { BACKGROUND, isAbort } from './queue';
import { countFor, ownNames, peekCount, peekCountry, queryFor, rangeWorks, type Search } from './search';
import { requireToken } from './upstream';

const IDLE_MS = 45_000; // the map polls every 4 seconds
let current: { key: string; stop: AbortController; lastPoll: number } | null = null;

let region: Country['region'] | null = null;
/** The part of the world I am digging in is counted first. */
export const lookingAt = (c: Country): void => { region = c.region; };
/** Then the biggest, because that is where the map changes most. */
const urgency = (c: Country): number => (BASELINE[c.id] ?? 0) * (c.region === region ? 50 : 1);

const own = (c: Country) => ownNames(c, null);
/** Bundled totals: current names plus earlier states that were this country alone (East Germany, Zaire). */
const BUNDLED = Object.fromEntries(COUNTRIES.map((c) => [c.id, own(c).reduce((a, n) => a + (DISCOGS_TOTALS[n.name] ?? 0), 0)]));

/**
 * Counts are always "released here": there is no way to count records by where the artist is from.
 * They cover a country's own names. The USSR's records are not Tajikistan's, so shared states only show up in the crate, by name.
 */
export function counts(filters: Filters): Counts {
  const f: Search = { genre: filters.genre, style: filters.style, decade: filters.decade };
  if (f.genre === null && f.style === null && f.decade === null) {
    stopCounting();
    return { counts: { ...BUNDLED }, done: COUNTRIES.length, total: COUNTRIES.length, baselineDate: DISCOGS_DATE };
  }
  requireToken();
  const result = Object.fromEntries(COUNTRIES.map((c) => [c.id, peekCountry(c, f, ownNames(c, f.decade))]));
  const done = Object.values(result).filter((n) => n !== null).length;
  if (done < COUNTRIES.length) keepCounting(f); else stopCounting();
  return { counts: result, done, total: COUNTRIES.length, baselineDate: null };
}
export function stopCounting(): void { current?.stop.abort(); current = null; }

function keepCounting(f: Search): void {
  const key = JSON.stringify(f);
  if (current?.key === key) { current.lastPoll = performance.now(); return; }
  stopCounting(); // the newest filters replace the older ones
  const me = (current = { key, stop: new AbortController(), lastPoll: performance.now() });
  void fill(f, me).catch(() => {}).finally(() => { if (current === me) current = null; }); // the next poll starts it again
}
async function fill(f: Search, me: NonNullable<typeof current>): Promise<void> {
  const ctx = newCtx(BACKGROUND, me.stop.signal);
  let misses = 0;
  const left = new Set(COUNTRIES);
  while (left.size) {
    if (me.stop.signal.aborted || performance.now() - me.lastPoll > IDLE_MS) return;
    const c = [...left].reduce((a, b) => (urgency(b) > urgency(a) ? b : a)); // looked up each time: the region may have changed
    try {
      if (f.decade !== null) await rangeWorks(ctx);
      for (const q of ownNames(c, f.decade).map((n) => queryFor(n, f))) if (!peekCount(q)) await countFor(q, ctx);
      left.delete(c); misses = 0;
    } catch (e) {
      if (isAbort(e) || !isOutage(e) || ++misses >= 3) return;
      await new Promise<void>((r) => { const t = setTimeout(r, 5_000 * misses); me.stop.signal.addEventListener('abort', () => { clearTimeout(t); r(); }, { once: true }); });
    }
  }
}
