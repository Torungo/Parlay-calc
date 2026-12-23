import { COUNTRIES, PAST } from './data';
import type { Country } from './types';

/** `via` is the word that matched when it was not the country's own name. `kind` says what sort of word it was. */
export type CountryMatch = { country: Country; via: string | null; kind: 'name' | 'past' | 'place' | 'alias'; score: number };

/** Lower case, no accents, no punctuation, "&" and "St" spelled out. Letters of every script survive. */
export const fold = (s: string): string => s.normalize('NFKD').replace(/\p{M}/gu, '').toLowerCase()
  .replace(/[ıİ]/g, 'i').replace(/ø/g, 'o').replace(/ł/g, 'l').replace(/đ/g, 'd').replace(/ə/g, 'e').replace(/&/g, ' and ').replace(/['’ʻ.]/g, '')
  .replace(/[^\p{L}\p{N}]+/gu, ' ').trim().replace(/\bst\b/g, 'saint');

/** Aliases that were once the country's name, so the palette can say "was Ceylon". */
const FORMER = new Set(['Burma', 'Swaziland', 'Ceylon', 'Siam', 'Persia', 'Gold Coast', 'British Honduras', 'Dutch Guiana', 'British Guiana', 'East Pakistan', 'Kampuchea', 'Macedonia', 'Abyssinia', 'Basutoland', 'Bechuanaland', 'Nyasaland',
  'Northern Rhodesia', 'Tanganyika', 'Portuguese Guinea', 'Spanish Guinea', 'French Guinea', 'French Sudan', 'New Hebrides', 'Ellice Islands', 'Gilbert Islands', 'Western Samoa', 'Formosa', 'Transjordan', 'Malaya', 'Ubangi-Shari', 'French Somaliland',
  'Portuguese Timor', 'Portuguese West Africa', 'Congo Free State', 'French Congo', 'United Arab Republic', 'Byelorussia', 'Moldavia', 'Kirghizia', 'Pleasant Island', 'Haute-Volta', 'East Germany', 'West Germany', 'GDR', 'DDR', 'Trucial States', 'East Timor']);

type Word = { text: string; raw: string; kind: CountryMatch['kind']; weight: number };
const INDEX: { country: Country; words: Word[] }[] = COUNTRIES.map((country) => {
  const words: Word[] = [];
  const add = (raw: string, kind: Word['kind'], weight: number) => { const text = fold(raw); if (text && !words.some((w) => w.text === text)) words.push({ text, raw, kind, weight }); };
  add(country.name, 'name', 0);
  add(country.id, 'name', 3);
  const heir = (name: string) => PAST.find((p) => p.name === name)?.lands[0][0].startsWith(country.id);
  for (const h of country.historical) add(h.name, 'past', !h.shared ? 2 : heir(h.name) ? 4 : 6);
  country.discogs.forEach((n, i) => add(n, i ? 'place' : FORMER.has(n) ? 'past' : 'alias', i ? 2 : 1));
  add(country.official, 'alias', 5);
  for (const a of country.aliases) add(a, FORMER.has(a) ? 'past' : 'alias', 2);
  add(country.capital, 'place', 4);
  return { country, words };
});

/** Edit distance with swapped neighbours counted once. Stops early above `max`. */
export function distance(a: string, b: string, max: number): number {
  if (Math.abs(a.length - b.length) > max) return max + 1;
  let before: number[] = [], prev = Array.from({ length: b.length + 1 }, (_, i) => i);
  for (let i = 1; i <= a.length; i++) {
    const row = [i];
    for (let j = 1; j <= b.length; j++) {
      const same = a[i - 1] === b[j - 1];
      row[j] = Math.min(prev[j] + 1, row[j - 1] + 1, prev[j - 1] + (same ? 0 : 1));
      if (i > 1 && j > 1 && a[i - 1] === b[j - 2] && a[i - 2] === b[j - 1]) row[j] = Math.min(row[j], before[j - 2] + 1);
    }
    if (Math.min(...row) > max) return max + 1;
    before = prev; prev = row;
  }
  return prev[b.length];
}

const slips = (q: string) => (q.length < 4 ? 0 : q.length < 8 ? 1 : 2);
/** Lower is better: exact, then start of the name, then start of a word, then inside, then typos. */
function score(q: string, w: Word): number | null {
  const t = w.text;
  if (t === q) return w.weight;
  if (q.length < 3 && w.weight > 3) return null; // two letters are not enough for "USSR" or a capital
  if (t.startsWith(q)) return 10 + w.weight + Math.min(4, (t.length - q.length) / 6);
  if (t.includes(` ${q}`)) return 20 + w.weight;
  if (q.length >= 3 && t.includes(q)) return 40 + w.weight;
  const max = slips(q);
  if (!max) return null;
  let best = distance(q, t, max);
  for (const part of t.split(' ')) if (part.length > 3) best = Math.min(best, distance(q, part, max) + 0.5);
  if (t.length > q.length) best = Math.min(best, distance(q, t.slice(0, q.length), max) + 0.7); // still typing, with a slip
  return best <= max + 0.7 ? 60 + best * 8 + w.weight + (t[0] === q[0] ? 0 : 6) : null;
}

/** Best countries first, with the word that matched. An empty query gives nothing. */
export function matchCountries(query: string): CountryMatch[] {
  const q = fold(query);
  if (!q) return [];
  const out: CountryMatch[] = [];
  for (const { country, words } of INDEX) {
    let best: CountryMatch | null = null;
    for (const w of words) {
      const s = score(q, w);
      if (s != null && (!best || s < best.score)) best = { country, via: w.kind === 'name' ? null : w.raw, kind: w.kind, score: s };
    }
    if (best) out.push(best);
  }
  out.sort((a, b) => a.score - b.score || a.country.name.localeCompare(b.country.name, 'en'));
  // Typo guesses are noise once something really matches.
  return out.length && out[0].score < 60 ? out.filter((m) => m.score < 60) : out;
}

export const searchCountries = (query: string): Country[] => matchCountries(query).map((m) => m.country);
