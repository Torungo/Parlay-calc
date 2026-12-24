/** The covers. The picture YouTube makes of a video is 480 x 360, and only a square of it is the sleeve. This runs in the page's worker and in the job that builds the collection. */
import type { Tones } from './types';

export type Square = readonly [x: number, y: number, size: number];
export const PICTURE_W = 480, PICTURE_H = 360;
/** Codes keep the data small: 0 = the middle of a wide video, 1 = the middle of an old 4:3 one, anything else is a square of its own. */
export const packCrop = ([x, y, s]: Square): number => (x === 105 && y === 45 && s === 270 ? 0 : x === 60 && y === 0 && s === 360 ? 1 : 2 + x + y * 481 + s * 481 * 361);
export function cropOf(code: number): Square {
  if (code === 0) return [105, 45, 270];
  if (code === 1) return [60, 0, 360];
  const n = code - 2; return [n % 481, Math.floor(n / 481) % 361, Math.floor(n / (481 * 361))];
}
/** The same square in a larger picture of the same video. Wide ones (1280 x 720) come without the black bars above and below. null = this picture does not show the whole square. */
export function cropIn([x, y, s]: Square, width: number, height: number): Square | null {
  const k = width / PICTURE_W, top = Math.abs(width / height - 4 / 3) < 0.03 ? 0 : Math.abs(width / height - 16 / 9) < 0.03 ? 45 : -1;
  if (top < 0 || y < top - 1 || y + s > PICTURE_H - top + 1) return null;
  return [Math.round(x * k), Math.max(0, Math.round((y - top) * k)), Math.round(s * k)];
}

/** Finds the sleeve in a picture: takes away plain borders, then the largest square in the middle of what is left. `data` is RGBA. */
export function findSquare(data: Uint8ClampedArray | Uint8Array, w = PICTURE_W, h = PICTURE_H): Square {
  const at = (x: number, y: number): number => (y * w + x) * 4;
  /** A line of pixels that is all one color, and the same color as the edge it belongs to. */
  const plain = (x0: number, y0: number, dx: number, dy: number, n: number, ref: readonly number[]): boolean => {
    let off = 0; const step = Math.max(1, Math.floor(n / 48)); let k = 0;
    for (let i = 0; i < n; i += step, k++) { const p = at(x0 + dx * i, y0 + dy * i), d = Math.max(Math.abs(data[p] - ref[0]), Math.abs(data[p + 1] - ref[1]), Math.abs(data[p + 2] - ref[2])); if (d > 20) off++; }
    return off <= k * 0.04;
  };
  const color = (x: number, y: number): number[] => { const p = at(x, y); return [data[p], data[p + 1], data[p + 2]]; };
  let x0 = 0, y0 = 0, x1 = w, y1 = h;
  // Twice: first the bars YouTube adds, then the border inside the video itself. Once it is square it is the sleeve, and a plain edge belongs to it.
  for (let pass = 0; pass < 2 && Math.abs((x1 - x0) / (y1 - y0) - 1) > 0.05; pass++) {
    const mx = (x0 + x1) >> 1, my = (y0 + y1) >> 1;
    const T = color(mx, y0 + 1), B = color(mx, y1 - 2), L = color(x0 + 1, my), R = color(x1 - 2, my);
    // A border is as wide on one side as on the other. What only one side has belongs to the cover: a clear sky, a dark corner.
    let a = 0, b = 0; while (a < (y1 - y0) * 0.35 && plain(x0, y0 + a, 1, 0, x1 - x0, T)) a++; while (b < (y1 - y0) * 0.35 && plain(x0, y1 - 1 - b, 1, 0, x1 - x0, B)) b++;
    const v = Math.min(a, b); y0 += v; y1 -= v; a = b = 0;
    while (a < (x1 - x0) * 0.4 && plain(x0 + a, y0, 0, 1, y1 - y0, L)) a++; while (b < (x1 - x0) * 0.4 && plain(x1 - 1 - b, y0, 0, 1, y1 - y0, R)) b++;
    const u = Math.min(a, b); x0 += u; x1 -= u;
  }
  const k = PICTURE_W / w, bw = x1 - x0, bh = y1 - y0;
  // Too little left is a dark cover or a line of text, not a border. Then the middle of the wide picture is the best guess.
  if (Math.min(bw, bh) < h * 0.42) return [105, 45, 270];
  const s = Math.min(bw, bh), x = x0 + Math.round((bw - s) / 2), y = y0 + Math.round((bh - s) / 2);
  // Within a few pixels of the two usual places it is that place.
  const near = (q: Square): boolean => Math.abs(x * k - q[0]) < 7 && Math.abs(y * k - q[1]) < 7 && Math.abs(s * k - q[2]) < 12;
  for (const q of [[105, 45, 270], [60, 0, 360]] as const) if (near(q)) return q;
  const m = Math.max(1, Math.round(s * 0.008)); // a hair inside, so no line of the border is left
  return [Math.round((x + m) * k), Math.round((y + m) * k), Math.round((s - 2 * m) * k)];
}

type Lab = [number, number, number];
const LIN = Float32Array.from({ length: 256 }, (_, i) => { const c = i / 255; return c <= 0.04045 ? c / 12.92 : ((c + 0.055) / 1.055) ** 2.4; });
const lab = (r: number, g: number, b: number): Lab => {
  const R = LIN[r], G = LIN[g], B = LIN[b], l = Math.cbrt(0.4122214708 * R + 0.5363325363 * G + 0.0514459929 * B), m = Math.cbrt(0.2119034982 * R + 0.6806995451 * G + 0.1073969566 * B), s = Math.cbrt(0.0883024619 * R + 0.2817188376 * G + 0.6299787005 * B);
  return [0.2104542553 * l + 0.793617785 * m - 0.0040720468 * s, 1.9779984951 * l - 2.428592205 * m + 0.4505937099 * s, 0.0259040371 * l + 0.7827717662 * m - 0.808675766 * s];
};
/** Three colors of a cover: the one that covers most and has some strength, a second one far from it, and the liveliest of the rest. `data` is RGBA of width w; only the square is read. */
export function tonesOf(data: Uint8ClampedArray | Uint8Array, w: number, [sx, sy, ss]: Square): Tones {
  const N = 26, pts: { p: Lab; c: [number, number, number] }[] = [];
  for (let j = 0; j < N; j++) for (let i = 0; i < N; i++) { const p = (Math.floor(sy + ((j + 0.5) * ss) / N) * w + Math.floor(sx + ((i + 0.5) * ss) / N)) * 4, c: [number, number, number] = [data[p], data[p + 1], data[p + 2]]; pts.push({ p: lab(...c), c }); }
  // Six groups, started far apart so that the same picture always gives the same colors.
  const far = (a: Lab, b: Lab): number => (a[0] - b[0]) ** 2 + 2.4 * ((a[1] - b[1]) ** 2 + (a[2] - b[2]) ** 2);
  const mids: Lab[] = [pts.reduce((a, q) => [a[0] + q.p[0] / pts.length, a[1] + q.p[1] / pts.length, a[2] + q.p[2] / pts.length] as Lab, [0, 0, 0] as Lab)];
  while (mids.length < 6) mids.push(pts.reduce((best, q) => { const d = Math.min(...mids.map((m) => far(m, q.p))); return d > best.d ? { d, p: q.p } : best; }, { d: -1, p: mids[0] }).p);
  let groups: { n: number; p: Lab; c: [number, number, number] }[] = [];
  for (let k = 0; k < 7; k++) {
    groups = mids.map(() => ({ n: 0, p: [0, 0, 0], c: [0, 0, 0] }));
    for (const q of pts) { let b = 0, d = Infinity; mids.forEach((m, i) => { const e = far(m, q.p); if (e < d) { d = e; b = i; } }); const g = groups[b]; g.n++; for (let i = 0; i < 3; i++) { g.p[i] += q.p[i]; g.c[i] += q.c[i]; } }
    groups.forEach((g, i) => { if (g.n) { for (let j = 0; j < 3; j++) { g.p[j] /= g.n; g.c[j] /= g.n; } mids[i] = g.p; } });
  }
  const live = groups.filter((g) => g.n > pts.length * 0.012), chroma = (g: { p: Lab }): number => Math.hypot(g.p[1], g.p[2]);
  const pick = (score: (g: (typeof live)[number]) => number): (typeof live)[number] => live.reduce((a, b) => (score(b) > score(a) ? b : a));
  const main = pick((g) => (g.n / pts.length) ** 0.6 * (0.02 + chroma(g))), second = pick((g) => (g === main ? -1 : (g.n / pts.length) ** 0.4 * (0.03 + Math.sqrt(far(g.p, main.p))))), accent = pick((g) => (g === main ? -0.5 : g === second ? -0.2 : chroma(g) + 0.15 * Math.sqrt(far(g.p, main.p))));
  return [main, second, accent].map((g) => g.c.reduce((n, v) => (n << 8) | Math.round(v), 0)) as unknown as Tones;
}
