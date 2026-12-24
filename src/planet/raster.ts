/** Which country is where: a picture of the whole world, one byte per spot, west to east and south to north. For the pointer, and as the ground the maps start from. */
import { COUNTRIES } from '@shared/countries';
import { type Land, NOBODY } from './land';

export const COLS = 2048, ROWS = 1024;

/**
 * Every line changes the country at the spot where it crosses a row, so it is enough to write down the changes and add them up from the west.
 * Two lines that cross each other by a hair leave a wrong number only between them. Stops now and then, so that a frame can be drawn in between.
 */
export function* raster({ points, start, left, right, across }: Land): Generator<void, Uint8Array> {
  const change = new Int16Array(COLS * ROWS), out = new Uint8Array(COLS * ROWS), kx = COLS / 360, ky = ROWS / 180; yield;
  for (let i = 0, done = 0; i < left.length; i++) {
    const step = right[i] - left[i]; if ((done += start[i + 1] - start[i]) > 20_000) { done = 0; yield; }
    for (let p = start[i]; p < start[i + 1] - 1; p++) {
      const x0 = (points[2 * p] + 180) * kx - 0.5, y0 = (points[2 * p + 1] + 90) * ky - 0.5, x1 = (points[2 * p + 2] + 180) * kx - 0.5, y1 = (points[2 * p + 3] + 90) * ky - 0.5;
      const north = y1 > y0, from = Math.ceil(north ? y0 : y1), to = Math.ceil(north ? y1 : y0), k = (x1 - x0) / (y1 - y0);
      for (let row = from; row < to; row++) { const col = Math.max(0, Math.ceil(x0 + (row - y0) * k)); if (col < COLS) change[row * COLS + col] += north ? step : -step; }
    }
  }
  for (const [a, b, land] of across) for (let row = Math.ceil((a + 90) * ky - 0.5); row < (b + 90) * ky - 0.5; row++) change[row * COLS] += land;
  for (let row = 0, k = 0; row < ROWS; row++) { if (row % 256 === 0) yield; for (let col = 0, n = 0; col < COLS; col++, k++) { n += change[k]; out[k] = n > 0 && (n <= COUNTRIES.length || n === NOBODY) ? n : 0; } }
  return out;
}
export const spot = (lon: number, lat: number): number => {
  const col = Math.floor(((((lon + 180) % 360) + 360) % 360) / 360 * COLS), row = Math.min(ROWS - 1, Math.max(0, Math.floor((lat + 90) / 180 * ROWS)));
  return row * COLS + Math.min(COLS - 1, col);
};
