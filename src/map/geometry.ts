import type { CountryId } from '@shared/types';

/** Everything here is projected once, into a world this many units wide. Zooming only multiplies. */
export const WORLD_W = 1000;
export type Box = [x0: number, y0: number, x1: number, y1: number];
export type Point = [x: number, y: number];
/** Closed rings as flat x,y pairs. */
export type Shape = { country: CountryId | null; name: string; main: boolean; rings: Float32Array[]; box: Box };
export type Place = {
  id: CountryId;
  /** Label point: where the dot sits and where a flight ends. */
  at: Point;
  /** The mainland and what lies close to it, without far overseas parts. */
  box: Box;
  /** Longest side of that box, in world units. Zero when there is no shape. */
  span: number;
  dot: boolean;
  shapes: Shape[];
};
export type World = { shapes: Shape[]; borders: Float32Array[]; places: Place[]; byId: Map<CountryId, Place>; box: Box; overseas: { name: string; at: Point }[] /* parts of France with an outline of their own */ };

/** Even-odd test over all rings, so holes (Lesotho in South Africa) work. */
export function inside(rings: Float32Array[], x: number, y: number): boolean {
  let hit = false;
  for (const r of rings) for (let i = 0, j = r.length - 2; i < r.length; j = i, i += 2) {
    const yi = r[i + 1], yj = r[j + 1];
    if (yi > y !== yj > y && x < ((r[j] - r[i]) * (y - yi)) / (yj - yi) + r[i]) hit = !hit;
  }
  return hit;
}
