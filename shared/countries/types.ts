import type { CountryId } from '../types';
export type Country = {
  id: CountryId;
  name: string; // everyday English name
  official: string;
  capital: string;
  region: 'Africa' | 'Americas' | 'Asia' | 'Europe' | 'Oceania';
  status: 'member' | 'observer' | 'other' | 'place'; // 193 members; Vatican + Palestine observers; Kosovo + Taiwan other; 13 that are no states, like Puerto Rico
  /** Extra search words: local names, old names, demonyms, common misspellings. */
  aliases: string[];
  /** Current Discogs country names, EXACTLY as Discogs spells them. Can be empty (Micronesia). */
  discogs: string[];
  /** Discogs names for earlier states that covered this land, with the years they apply. */
  historical: { name: string; from: number; to: number; shared: boolean /* also covered other countries, e.g. USSR */ }[];
  neighbors: CountryId[];
  /** Natural Earth numeric id (string, zero-padded as in world-atlas), or null when 1:50m has no shape. */
  shapeId: string | null;
  /** Good label/fly-to point. */
  lon: number; lat: number;
  /** Draw a clickable dot because the shape is too small (or missing). */
  dot: boolean;
};
