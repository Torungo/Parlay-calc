import type { Counts, CountryId } from '@shared/types';
import type { CountryMatch } from '@shared/countries';
import { count } from '@/lib/format';

export const recordsText = (counts: Counts | null, id: CountryId): string => {
  const n = counts?.counts[id];
  return n == null ? 'Not counted yet' : n === 0 ? 'No records' : n === 1 ? '1 record' : `${count(n)} records`;
};
const the = (name: string) => (/^(USSR|Ottoman|Protectorate|Czech And|Dutch East|German Dem)/.test(name) ? `the ${name}` : name);
/** Why a country is in the results when its own name did not match. */
export function matchText(m: CountryMatch): string | null {
  if (!m.via) return null;
  if (m.kind === 'past') return m.country.historical.some((h) => h.name === m.via && h.shared) ? `was part of ${the(m.via)}` : `was ${the(m.via)}`;
  return m.kind === 'place' ? `includes ${m.via}` : `matches ${m.via}`;
}
