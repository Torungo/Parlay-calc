/** The picture YouTube makes of a video is 480 x 360. Only a square of it is the sleeve. */
export type Square = readonly [x: number, y: number, size: number];
export const PICTURE_W = 480, PICTURE_H = 360;
/** Codes keep the data small: 0 = the middle of a wide video, 1 = the middle of an old 4:3 one, anything else is a square of its own. */
export const packCrop = ([x, y, s]: Square): number => (x === 105 && y === 45 && s === 270 ? 0 : x === 60 && y === 0 && s === 360 ? 1 : 2 + x + y * 481 + s * 481 * 361);
export function cropOf(code: number): Square {
  if (code === 0) return [105, 45, 270];
  if (code === 1) return [60, 0, 360];
  const n = code - 2; return [n % 481, Math.floor(n / 481) % 361, Math.floor(n / (481 * 361))];
}
