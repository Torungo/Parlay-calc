import type { CountryId } from '../types';
import { COUNTRIES, PAST, REGION_NAMES } from './data';
import raw from './discogs-names.json';
import type { Country } from './types';

export type { Country };
export { COUNTRIES, REGION_NAMES };
export { searchCountries, matchCountries, type CountryMatch } from './search';

/** Discogs' own totals per country name, captured on DISCOGS_DATE. */
export const DISCOGS_TOTALS: Record<string, number> = raw.names;
export const DISCOGS_DATE: string = raw.captured;

export const byId: Record<CountryId, Country> = Object.fromEntries(COUNTRIES.map((c) => [c.id, c]));

const current = new Map<string, CountryId>();
for (const c of COUNTRIES) for (const n of c.discogs) current.set(n, c.id);

/**
 * Which of the 197 countries a Discogs country text belongs to. Region names ("Europe") and unknown text give null.
 * A state that split up goes to its main successor (USSR to Russia, Czechoslovakia to Czechia), or, when `year` is given,
 * to the only country still in it that year.
 */
export function countryForDiscogsName(name: string, year?: number | null): CountryId | null {
  const now = current.get(name);
  if (now) return now;
  const past = PAST.find((p) => p.name === name);
  if (!past) return null;
  const all = past.lands.flatMap(([ids, from, to]) => ids.split(' ').map((id) => ({ id, from, to })));
  const then = year == null ? [] : all.filter((l) => year >= l.from && year <= l.to);
  return then.length === 1 ? then[0].id : all[0].id;
}

/** Records per country under its current Discogs names, with no filters. */
export const BASELINE: Record<CountryId, number> = Object.fromEntries(COUNTRIES.map((c) => [c.id, c.discogs.reduce((sum, n) => sum + (DISCOGS_TOTALS[n] ?? 0), 0)]));
