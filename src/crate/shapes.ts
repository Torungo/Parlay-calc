/** The three things there are: a sleeve's board, the disc, the crate's glass. Plain lists of corners, built once. */
import { TAU } from '../core/math';
import { BOX, THICK } from './place';

type P2 = readonly [number, number];
/** A rectangle with round corners, counterclockwise. `r` in the order bottom left, bottom right, top right, top left. */
export function rounded(x0: number, y0: number, x1: number, y1: number, r: readonly [number, number, number, number], steps: number): P2[] {
  const out: P2[] = [], at: [number, number, number, number][] = [[x0, y0, r[0], 2], [x1, y0, r[1], 3], [x1, y1, r[2], 0], [x0, y1, r[3], 1]];
  for (const [x, y, q, turn] of at) {
    if (!q) { out.push([x, y]); continue; }
    const cx = x + (x === x0 ? q : -q), cy = y + (y === y0 ? q : -q);
    for (let i = 0; i <= steps; i++) { const a = (turn + i / steps) * (TAU / 4); out.push([cx + Math.cos(a) * q, cy + Math.sin(a) * q]); }
  }
  return out;
}

/** Position and part (0 board, 1 the tab on top), then the normal: 7 numbers a corner. The board is 1 x 1 around the middle, the front looks to +z. */
export function sleeveMesh(): Float32Array {
  const out: number[] = [];
  const board = (edge: readonly P2[], z0: number, z1: number, part: number): void => {
    const v = (x: number, y: number, z: number, nx: number, ny: number, nz: number) => out.push(x, y, z, part, nx, ny, nz), n = edge.length;
    for (let i = 0; i < n; i++) {
      const [ax, ay] = edge[i], [bx, by] = edge[(i + 1) % n];
      if (i > 0 && i < n - 1) { const [ox, oy] = edge[0]; v(ox, oy, z1, 0, 0, 1); v(ax, ay, z1, 0, 0, 1); v(bx, by, z1, 0, 0, 1); v(ox, oy, z0, 0, 0, -1); v(bx, by, z0, 0, 0, -1); v(ax, ay, z0, 0, 0, -1); }
      const l = Math.hypot(bx - ax, by - ay) || 1, nx = (by - ay) / l, ny = -(bx - ax) / l;
      v(ax, ay, z1, nx, ny, 0); v(ax, ay, z0, nx, ny, 0); v(bx, by, z0, nx, ny, 0); v(ax, ay, z1, nx, ny, 0); v(bx, by, z0, nx, ny, 0); v(bx, by, z1, nx, ny, 0);
    }
  };
  board(rounded(-0.5, -0.5, 0.5, 0.5, [0.012, 0.012, 0.012, 0.012], 3), -THICK / 2, THICK / 2, 0);
  board(rounded(-0.085, 0.42, 0.085, 0.545, [0, 0, 0.016, 0.016], 4), -THICK / 2 - 0.004, -THICK / 2, 1); // behind the sleeve, like the tab of a divider card
  return new Float32Array(out);
}

/** A round plate with a rim: x, y on the unit circle, z -1..1, and 1 where it is the rim. */
export function discMesh(n = 160): Float32Array {
  const out: number[] = [];
  for (let i = 0; i < n; i++) {
    const a = (i / n) * TAU, b = ((i + 1) / n) * TAU, ax = Math.cos(a), ay = Math.sin(a), bx = Math.cos(b), by = Math.sin(b);
    out.push(0, 0, 1, 0, ax, ay, 1, 0, bx, by, 1, 0, ax, ay, 1, 1, ax, ay, -1, 1, bx, by, -1, 1, ax, ay, 1, 1, bx, by, -1, 1, bx, by, 1, 1);
  }
  return new Float32Array(out);
}

/** The crate: position, normal, and whether it is a cut edge (1) or a face, there how far from the edge (0 at the edge, 1 well inside). 8 numbers a corner. From back to front, because glass is laid over what is behind it. */
export function boxMesh(): Float32Array {
  const out: number[] = [], { half, glass, front, back, low, high } = BOX, t = glass;
  const plate = (edge: readonly P2[], thick: number, at: (x: number, y: number, z: number) => readonly [number, number, number]): void => {
    const o = at(0, 0, 0), dir = (x: number, y: number, z: number): [number, number, number] => { const p = at(x, y, z); return [p[0] - o[0], p[1] - o[1], p[2] - o[2]]; };
    const v = (x: number, y: number, z: number, nor: readonly number[], kind: number, inside: number) => { out.push(...at(x, y, z), nor[0], nor[1], nor[2], kind, inside); };
    const n = edge.length, wide = 0.05, up = dir(0, 0, 1), down = dir(0, 0, -1);
    // The same outline a little further in: between the two the light that leaks from the edge fades out.
    const side = edge.map(([ax, ay], i) => { const [bx, by] = edge[(i + 1) % n], l = Math.hypot(bx - ax, by - ay) || 1; return [(by - ay) / l, -(bx - ax) / l] as P2; });
    const inner = edge.map(([x, y], i) => { const a = side[(i + n - 1) % n], b = side[i], mx = a[0] + b[0], my = a[1] + b[1], k = Math.min(2.2, 2 / Math.max(0.2, mx * mx + my * my)); return [x - mx * k * wide * 0.5 * 2 / 2, y - my * k * wide * 0.5 * 2 / 2] as P2; });
    for (let i = 0; i < n; i++) {
      const j = (i + 1) % n, [ax, ay] = edge[i], [bx, by] = edge[j], [cx, cy] = inner[i], [dx, dy] = inner[j];
      for (const [z, nor, turned] of [[thick / 2, up, false], [-thick / 2, down, true]] as const) {
        const tri = (p: [number, number, number][]) => { if (turned) p.reverse(); for (const [x, y, inside] of p) v(x, y, z, nor, 0, inside); };
        tri([[ax, ay, 0], [bx, by, 0], [dx, dy, 1]]); tri([[ax, ay, 0], [dx, dy, 1], [cx, cy, 1]]);
        if (i > 0 && i < n - 1) tri([[inner[0][0], inner[0][1], 1], [cx, cy, 1], [dx, dy, 1]]);
      }
      const nor = dir(side[i][0], side[i][1], 0);
      v(ax, ay, thick / 2, nor, 1, 0); v(ax, ay, -thick / 2, nor, 1, 0); v(bx, by, -thick / 2, nor, 1, 0); v(ax, ay, thick / 2, nor, 1, 0); v(bx, by, -thick / 2, nor, 1, 0); v(bx, by, thick / 2, nor, 1, 0);
    }
  };
  const w = half + t, long = front - back;
  // Side walls: low in front, then up in one smooth line to the back.
  const profile = (): P2[] => { const e: P2[] = [[0, 0], [long, 0], [long, high - 0.03], [long - 0.03, high]]; for (let i = 0; i <= 14; i++) { const s = 1 - i / 14, q = s * s * (3 - 2 * s); e.push([0.12 + s * long * 0.62, low + (high - low) * q]); } e.push([0.004, low]); return e; };
  plate(rounded(-w, 0, w, high, [0, 0, 0.03, 0.03], 4), t, (x, y, z) => [x, y, back + z]);
  plate(rounded(-half, back, half, front, [0, 0, 0, 0], 1), t, (x, y, z) => [x, BOX.floor - t / 2 + z, -y + front + back]);
  plate(profile(), t, (x, y, z) => [half + t / 2 + z, y, front - x]);
  plate(profile(), t, (x, y, z) => [-half - t / 2 + z, y, front - x]);
  plate(rounded(-w, 0, w, low, [0, 0, 0.022, 0.022], 4), t, (x, y, z) => [x, y, front + z]);
  return new Float32Array(out);
}
