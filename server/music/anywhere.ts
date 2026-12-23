/** "Dig" (one record) and "Take me anywhere" (a place and a time that really has records). */
import { randomUUID } from 'node:crypto';
import { BASELINE, byId, COUNTRIES, type Country } from '../../shared/countries';
import { type CountryId, type Crate, DECADES, DEFAULT_FILTERS, type Filters, GENRES, type ReleaseCard } from '../../shared/types';
import { HttpError } from '../lib/http';
import { randomByArtist } from './artists';
import type { Ctx } from './cache';
import { toCard } from './discogs';
import { digReleased } from './dig';
import { bias, pickCards, rngFrom, type Rng, weighted } from './sample';
import { namesFor, peekCountry } from './search';
import { sample } from './dig';

async function oneFrom(c: Country, f: Filters, ctx: Ctx, seed: string): Promise<ReleaseCard | null> {
  if (f.mode === 'artists') return randomByArtist(c, f, seed, ctx);
  const names = namesFor(c, f.decade);
  if (!names.length) return null;
  const rng = rngFrom(seed), { pool } = await sample(names, f, rng, ctx, bias(f.rarity) ? 2 : 1, 1);
  const card = pickCards(pool, 1, bias(f.rarity), rng)[0];
  return card ? toCard(card) : null;
}

export async function randomRecord(country: Country | null, f: Filters, ctx: Ctx, seed: string = randomUUID()): Promise<{ card: ReleaseCard; countryId: CountryId }> {
  if (country) {
    const card = await oneFrom(country, f, ctx, seed);
    if (card) return { card, countryId: country.id };
    throw new HttpError(404, 'not_found', f.mode === 'artists' ? `No matching record turned up for the artists checked from ${country.name}. Try again or loosen the filters.` : `No records match these filters in ${country.name}.`);
  }
  // Real totals where we have them, otherwise the country's size, flattened so that small places get a turn.
  const rng = rngFrom(seed), left = new Set(COUNTRIES);
  for (let i = 0; i < 8 && left.size; i++) {
    const last = i >= 6; // stop being adventurous: go where there is most
    const c = weighted([...left], (x) => { const n = f.mode === 'released' ? peekCountry(x, f) : null; return (n ?? BASELINE[x.id] ?? 0) ** (last ? 1 : 0.4); }, rng);
    if (!c) break;
    left.delete(c);
    const card = await oneFrom(c, f, ctx, `${seed}:${i}`);
    if (card) return { card, countryId: c.id };
  }
  throw new HttpError(404, 'not_found', 'Nothing turned up for these filters after trying several countries. Loosen them a little.');
}

/** Read genre and decade off a real record, so the place we land on always has at least one. */
export async function anywhere(ctx: Ctx, seed: string = randomUUID()): Promise<Crate> {
  const rng: Rng = rngFrom(seed), left = new Set(COUNTRIES.filter((c) => c.discogs.length));
  for (let i = 0; i < 5; i++) {
    const c = weighted([...left], (x) => (BASELINE[x.id] ?? 0) ** 0.3, rng);
    if (!c) break;
    left.delete(c);
    const own = namesFor(c, null).filter((n) => !n.shared), { pool } = await sample(own, DEFAULT_FILTERS, rngFrom(`${seed}:${i}`), ctx, 1, 1);
    // Every distinct genre and decade on the page counts, common pairs a little more, so it is not always pop from the 1980s.
    const spots = new Map<string, { genre: string; decade: number; n: number }>();
    for (const { card } of pool) {
      const decade = card.year === null ? null : Math.floor(card.year / 10) * 10;
      if (decade === null || !(DECADES as readonly number[]).includes(decade)) continue;
      for (const genre of card.genres) {
        if (!(GENRES as readonly string[]).includes(genre)) continue;
        const k = `${genre}|${decade}`, s = spots.get(k) ?? { genre, decade, n: 0 };
        s.n++; spots.set(k, s);
      }
    }
    const spot = weighted([...spots.values()], (s) => Math.sqrt(s.n) * (s.genre === 'Non-Music' ? 0.1 : 1), rng);
    if (!spot) continue;
    const crate = await digReleased(byId[c.id], { ...DEFAULT_FILTERS, genre: spot.genre, decade: spot.decade }, Math.floor(rng() * 2 ** 31), ctx);
    if (crate.cards.length) return crate;
  }
  throw new HttpError(502, 'upstream', 'No place with records turned up this time. Try again.');
}
