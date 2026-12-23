import type { Rarity, RarityTier } from '../../shared/types';

/**
 * Rarity, from how many Discogs members say they have a record ("have") and want it ("want").
 *
 * score = 100 * (1 - log(have + 1) / log(20001)), so every tenfold jump in owners costs the same:
 *   0 owners 100, 1 owner 93, 10 owners 76, 100 owners 53, 1,000 owners 30, 20,000 or more 0.
 * If more people want it than have it, up to 5 points are added: log2(want / have), capped at 5.
 * The tier and its label use "have" alone, because the label is a statement about how many people own it.
 *   0-10 ghost, 11-75 rare, 76-400 uncommon, 401-2,500 known, above that common.
 * No count from Discogs is not a count of zero: tier unknown, score 50, and sampling treats it as neither rare nor common.
 * It measures Discogs collections, not price or how many copies were pressed.
 */
const TIERS: [max: number, tier: RarityTier, label: string][] = [
  [10, 'ghost', 'Almost nobody has this'],
  [75, 'rare', 'Few people have this'],
  [400, 'uncommon', 'Some collectors have this'],
  [2500, 'known', 'Many people have this'],
  [Infinity, 'common', 'Well known'],
];
export function rarity(haveIn: number | null, wantIn: number | null): Rarity {
  const clean = (n: number | null) => (n !== null && Number.isFinite(n) && n >= 0 ? Math.floor(n) : null), have = clean(haveIn), want = clean(wantIn);
  if (have === null) return { have, want, score: 50, tier: 'unknown', label: "Discogs doesn't say how many people have it" };
  const base = 100 * (1 - Math.log(have + 1) / Math.log(20_001));
  const wanted = want !== null && want > have ? Math.min(5, Math.log2(want / Math.max(1, have))) : 0;
  const [, tier, label] = TIERS.find(([max]) => have <= max)!;
  return { have, want, score: Math.round(Math.min(100, Math.max(0, base + Math.max(0, wanted)))), tier, label };
}
