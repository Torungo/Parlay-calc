import type { CountryId } from '@shared/types';
import { byId } from '@shared/countries';

const KEY = 'world-crate.recent-countries', MAX = 6;
/** Countries visited lately, newest first. Lives in this browser only. */
export function recentCountries(): CountryId[] {
  try { const v: unknown = JSON.parse(localStorage.getItem(KEY) ?? '[]'); return Array.isArray(v) ? v.filter((x): x is CountryId => typeof x === 'string' && x in byId).slice(0, MAX) : []; }
  catch { return []; }
}
export function rememberCountry(id: CountryId): void {
  try { localStorage.setItem(KEY, JSON.stringify([id, ...recentCountries().filter((x) => x !== id)].slice(0, MAX))); } catch { /* storage is full or blocked: nothing to remember */ }
}
