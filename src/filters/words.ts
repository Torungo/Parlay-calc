import type { Filters } from '@shared/types';
import { decadeName } from '@/lib/format';

export const RARITY_MID = 50;
/** The slider in words. Exactly the middle means no preference. */
export function rarityWords(v: number): string {
  if (v === RARITY_MID) return 'Any rarity';
  if (v <= 20) return 'Well known';
  if (v < RARITY_MID) return 'Fairly well known';
  if (v < 80) return 'Harder to find';
  return 'Almost nobody has this';
}
export const modeWords = (m: Filters['mode']): string => (m === 'released' ? 'Released here' : 'Artists from here');
export const MODE_HELP = 'Released here means where the record came out, not where the artist is from.';

/** How many filters differ from "everything". */
export const activeCount = (f: Filters): number =>
  Number(f.genre !== null) + Number(f.style !== null) + Number(f.decade !== null) + Number(f.mode !== 'released') + Number(f.rarity !== RARITY_MID);

/** "Latin, Cumbia, 1970s" for places that need the filters in one line. Empty when nothing is chosen. */
export const filterWords = (f: Filters): string =>
  [f.genre, f.style, f.decade === null ? null : decadeName(f.decade), f.mode === 'artists' ? 'Artists from here' : null, f.rarity === RARITY_MID ? null : rarityWords(f.rarity)].filter(Boolean).join(', ');
