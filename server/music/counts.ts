/** Records per country for the map. Answers at once with what is known; one background worker fills in the rest. */
import { BASELINE, COUNTRIES, DISCOGS_DATE } from '../../shared/countries';
import type { Counts, Filters } from '../../shared/types';
import { isOutage, newCtx } from './cache';
import { BACKGROUND, isAbort } from './queue';
import { countFor, namesFor, peekCount, peekCountry, queryFor, type Search } from './search';
import { requireToken } from './upstream';

const IDLE_MS = 45_000; // the map polls every 4 seconds
let current: { key: string; stop: AbortController; lastPoll: number } | null = null;
// Biggest first: that is where the map changes most.
const ORDER = [...COUNTRIES].sort((a, b) => (BASELINE[b.id] ?? 0) - (BASELINE[a.id] ?? 0));

/** Counts are always "released here": there is no way to count records by where the artist is from. */
export function counts(filters: Filters): Counts {
  const f: Search = { genre: filters.genre, style: filters.style, decade: filters.decade };
  if (f.genre === null && f.style === null && f.decade === null) {
    stopCounting();
    return { counts: { ...BASELINE }, done: COUNTRIES.length, total: COUNTRIES.length, baselineDate: DISCOGS_DATE };
  }
  requireToken();
  const result = Object.fromEntries(COUNTRIES.map((c) => [c.id, peekCountry(c, f)]));
  const done = Object.values(result).filter((n) => n !== null).length;
  if (done < COUNTRIES.length) keepCounting(f); else stopCounting();
  return { counts: result, done, total: COUNTRIES.length, baselineDate: null };
}
export function stopCounting(): void { current?.stop.abort(); current = null; }

function keepCounting(f: Search): void {
  const key = JSON.stringify(f);
  if (current?.key === key) { current.lastPoll = Date.now(); return; }
  stopCounting(); // the newest filters replace the older ones
  const me = (current = { key, stop: new AbortController(), lastPoll: Date.now() });
  void fill(f, me).catch(() => {}).finally(() => { if (current === me) current = null; }); // the next poll starts it again
}
async function fill(f: Search, me: NonNullable<typeof current>): Promise<void> {
  const ctx = newCtx(BACKGROUND, me.stop.signal);
  let misses = 0;
  for (const c of ORDER) for (const n of namesFor(c, f.decade)) {
    const q = queryFor(n.name, f);
    if (peekCount(q)) continue;
    if (me.stop.signal.aborted || Date.now() - me.lastPoll > IDLE_MS) return;
    try { await countFor(q, ctx); misses = 0; }
    catch (e) {
      if (isAbort(e) || !isOutage(e) || ++misses >= 3) return;
      await new Promise<void>((r) => { const t = setTimeout(r, 5_000 * misses); me.stop.signal.addEventListener('abort', () => { clearTimeout(t); r(); }, { once: true }); });
    }
  }
}
