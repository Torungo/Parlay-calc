/** Work on pixels that must not hold up the picture. The worker does it; nothing here needs a page. */

/** The sides of the smaller copies of a picture, itself included, down to `end`. */
export const sides = (size: number, end = 8): number[] => { const s = [size]; while (s[s.length - 1] / 2 >= end) s.push(Math.floor(s[s.length - 1] / 2)); return s; };
export const bytesOf = (size: number): number => sides(size).reduce((n, s) => n + s * s * 4, 0);

const LIN = Float32Array.from({ length: 256 }, (_, i) => { const c = i / 255; return c <= 0.04045 ? c / 12.92 : ((c + 0.055) / 1.055) ** 2.4; });
const GAM = Uint8Array.from({ length: 4097 }, (_, i) => { const c = i / 4096; return Math.round(255 * (c <= 0.0031308 ? c * 12.92 : 1.055 * c ** (1 / 2.4) - 0.055)); });

/** A picture and all its smaller copies in one piece, the largest first. Light is averaged as light, so fine lettering does not go dark. */
export function withSmaller(top: Uint8ClampedArray | Uint8Array, size: number): Uint8Array {
  const out = new Uint8Array(bytesOf(size)), all = sides(size); out.set(top); let from = 0;
  for (let l = 1; l < all.length; l++) {
    const a = all[l - 1], b = all[l], to = from + a * a * 4;
    for (let y = 0; y < b; y++) for (let x = 0; x < b; x++) {
      const p = from + (y * 2 * a + x * 2) * 4, q = p + a * 4, o = to + (y * b + x) * 4;
      for (let c = 0; c < 3; c++) out[o + c] = GAM[((LIN[out[p + c]] + LIN[out[p + 4 + c]] + LIN[out[q + c]] + LIN[out[q + 4 + c]]) * 1024) | 0];
      out[o + 3] = 255;
    }
    from = to;
  }
  return out;
}

/** Brings back a little of the bite that a picture loses when it is made larger. `by` is the strength, `r` the size of what counts as an edge. */
export function sharpen(px: Uint8ClampedArray, size: number, by: number, r: number): void {
  const was = Uint8ClampedArray.from(px), row = size * 4;
  for (let y = r; y < size - r; y++) for (let x = r; x < size - r; x++) {
    const p = (y * size + x) * 4;
    for (let c = 0; c < 3; c++) {
      const m = was[p + c], around = (was[p + c - r * 4] + was[p + c + r * 4] + was[p + c - r * row] + was[p + c + r * row]) / 4, d = m - around;
      px[p + c] = m + Math.max(-26, Math.min(26, d * by));
    }
  }
}

/** A picture with nothing on it: the black frame some videos begin with. */
export function isBlank(px: Uint8ClampedArray, w: number, x0: number, y0: number, s: number): boolean {
  let sum = 0, sq = 0, n = 0;
  for (let y = y0 + 4; y < y0 + s - 4; y += 6) for (let x = x0 + 4; x < x0 + s - 4; x += 6) { const p = (y * w + x) * 4, l = px[p] * 0.3 + px[p + 1] * 0.59 + px[p + 2] * 0.11; sum += l; sq += l * l; n++; }
  const mean = sum / n; return mean < 14 && sq / n - mean * mean < 20;
}

/** Numbers that look random and are always the same for the same seed. */
export const random = (seed: number): (() => number) => { let a = seed >>> 0; return () => { a = (a + 0x6d2b79f5) | 0; let t = Math.imul(a ^ (a >>> 15), 1 | a); t = (t + Math.imul(t ^ (t >>> 7), 61 | t)) ^ t; return ((t ^ (t >>> 14)) >>> 0) / 4294967296; }; };

/**
 * What years in crates do to cardboard, once for all sleeves (each uses it turned another way).
 * Red: how easily the print is rubbed off here, so that the paper shows: 1 goes first. A sleeve in good shape shows only a little of it.
 * Green: the ring the disc presses into the sleeve. Blue: the grain of the paper. Alpha: where it is greasy and shines.
 */
export function wear(size: number): Uint8Array {
  const r = random(33), out = new Uint8Array(size * size * 4), lattice = Float32Array.from({ length: 65536 }, r);
  const noise = (x: number, y: number): number => {
    const i = Math.floor(x), j = Math.floor(y), u = x - i, v = y - j, a = u * u * (3 - 2 * u), b = v * v * (3 - 2 * v), at = (p: number, q: number) => lattice[((q & 255) << 8) | (p & 255)];
    return (at(i, j) * (1 - a) + at(i + 1, j) * a) * (1 - b) + (at(i, j + 1) * (1 - a) + at(i + 1, j + 1) * a) * b;
  };
  const step = (lo: number, hi: number, x: number): number => { const t = Math.max(0, Math.min(1, (x - lo) / (hi - lo))); return t * t * (3 - 2 * t); };
  for (let y = 0; y < size; y++) for (let x = 0; x < size; x++) {
    const u = (x + 0.5) / size, v = (y + 0.5) / size, eu = Math.min(u, 1 - u), ev = Math.min(v, 1 - v), e = Math.min(eu, ev), corner = Math.hypot(eu, ev), d = Math.hypot(u - 0.5, v - 0.5), o = (y * size + x) * 4;
    const blot = noise(u * 5 + 3, v * 5) * 0.65 + noise(u * 13, v * 13 + 7) * 0.35, chip = noise(u * 34, v * 34) * 0.55 + noise(u * 97 + 5, v * 97) * 0.45, fine = noise(u * 230 + 9, v * 230);
    // A hair along the fold, chips here and there where hands take hold, and the corners, always the corners.
    const fold = Math.exp(-e / 0.0022) * step(0.3, 0.75, blot) * (0.5 + 0.5 * fine), chips = step(0.6, 0.78, chip) * Math.exp(-e / 0.0055) * step(0.45, 0.72, blot) * 1.1, tip = Math.exp(-((corner / 0.017) ** 1.6)) * (0.75 + 0.5 * chip) + Math.exp(-corner / 0.03) * step(0.55, 0.75, chip) * 0.7;
    const rubbed = Math.min(1, Math.max(fold, chips, tip) * 0.92 + step(0.955, 0.99, fine) * step(0.6, 0.8, blot) * 0.4);
    const a = Math.atan2(v - 0.5, u - 0.5), part = step(0.44, 0.72, noise(a * 3.1 + 40, 1.5) * 0.6 + noise(u * 60, v * 60 + 20) * 0.4), ring = (Math.exp(-(((d - 0.466) / 0.007) ** 2)) + 0.45 * Math.exp(-(((d - 0.455) / 0.02) ** 2)) + 0.3 * Math.exp(-(((d - 0.166) / 0.006) ** 2))) * part;
    out[o] = 255 * rubbed; out[o + 1] = 255 * Math.min(1, ring); out[o + 2] = 255 * Math.min(1, 0.5 + (r() - 0.5) * 0.5 + (fine - 0.5) * 0.4); out[o + 3] = 255 * blot;
  }
  return out;
}
