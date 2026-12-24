/**
 * The land as lines: every coast and every border once, with the country on its left and on its right (0 = water). Written by tools/planet.ts.
 * Numbers of countries are their place in COUNTRIES plus one.
 */

/** Land that belongs to no country I can pick: Antarctica, Western Sahara. */
export const NOBODY = 255;
/** `points` are whole steps of the source's grid. `step`: this line is stored in steps of 2^step of them, because nobody would see more. */
export type Line = { left: number; right: number; step: number; points: [x: number, y: number][] };
type Source = { kx: number; ky: number; tx: number; ty: number; lines: Line[]; across: [from: number, to: number, land: number][] };

export type Land = {
  /** Degrees, lon and lat in turn, all lines one after the other. */
  points: Float32Array;
  /** Where each line starts in `points`, counted in points, and one more for the end. */
  start: Uint32Array;
  left: Uint8Array; right: Uint8Array;
  /** Land that crosses the date line: from latitude, to latitude, country. */
  across: number[][];
};

/** Heads, steps to the east and steps to the north are written apart: like next to like packs smaller. */
export function encode(s: Source): Uint8Array {
  const head: number[] = [], xs: number[] = [], ys: number[] = [];
  const put = (o: number[], v: number) => { while (v > 127) { o.push((v & 127) | 128); v = Math.floor(v / 128); } o.push(v); }, zig = (v: number): number => (v < 0 ? -2 * v - 1 : 2 * v);
  let lx = 0, ly = 0;
  put(head, s.lines.length); put(head, s.across.length); for (const [a, b, land] of s.across) { put(head, zig(a)); put(head, zig(b)); put(head, land); }
  for (const { left, right, step, points } of s.lines) {
    const k = 2 ** step, [x0, y0] = points[0], n = points.length, [x1, y1] = points[n - 1], closed = x0 === x1 && y0 === y1;
    put(head, left); put(head, right); put(head, n * 2 + (closed ? 1 : 0)); head.push(step); put(head, zig(x0 - lx)); put(head, zig(y0 - ly)); lx = x0; ly = y0;
    let x = 0, y = 0; // in coarse steps from the first point
    for (let i = 1; i < n - 1; i++) { const X = Math.round((points[i][0] - x0) / k), Y = Math.round((points[i][1] - y0) / k); put(xs, zig(X - x)); put(ys, zig(Y - y)); x = X; y = Y; }
    if (!closed) { put(head, zig(x1 - x0 - x * k)); put(head, zig(y1 - y0 - y * k)); } // the ends stay exact: other lines meet there
  }
  const floats = new Uint8Array(new Float64Array([s.kx, s.ky, s.tx, s.ty]).buffer), sizes = new Uint8Array(new Uint32Array([head.length, xs.length, ys.length]).buffer);
  return Uint8Array.from([...floats, ...sizes, ...head, ...xs, ...ys]);
}

export function decode(file: ArrayBuffer): Land {
  const [kx, ky, tx, ty] = new Float64Array(file, 0, 4), [heads, xs] = new Uint32Array(file, 32, 3), b = new Uint8Array(file, 44);
  const at = [0, heads, heads + xs]; // the three streams
  const get = (s: 0 | 1 | 2): number => { let v = 0, m = 1, c = 0; do { c = b[at[s]++]; v += (c & 127) * m; m *= 128; } while (c > 127); return v; }, zag = (v: number): number => (v & 1 ? -(v + 1) / 2 : v / 2);
  const lat = () => Math.fround(zag(get(0)) * ky + ty); // the same rounding as the points, so that an edge is an edge
  const count = get(0), across = Array.from({ length: get(0) }, () => [lat(), lat(), get(0)]);
  const start = new Uint32Array(count + 1), left = new Uint8Array(count), right = new Uint8Array(count);
  let points = new Float32Array(1 << 17), n = 0, lx = 0, ly = 0;
  const add = (x: number, y: number) => { if (n + 2 > points.length) { const more = new Float32Array(points.length * 2); more.set(points); points = more; } points[n++] = x * kx + tx; points[n++] = y * ky + ty; };
  for (let i = 0; i < count; i++) {
    left[i] = get(0); right[i] = get(0); const c = get(0), size = c >> 1, k = 2 ** b[at[0]++], x0 = (lx += zag(get(0))), y0 = (ly += zag(get(0)));
    let x = x0, y = y0; add(x, y);
    for (let j = 2; j < size; j++) add((x += zag(get(1)) * k), (y += zag(get(2)) * k));
    if (c & 1) add(x0, y0); else add(x + zag(get(0)), y + zag(get(0)));
    start[i + 1] = n / 2;
  }
  return { points: points.slice(0, n), start, left, right, across };
}
