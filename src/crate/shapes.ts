/** The three things there are: a sleeve's board, the disc, the crate's glass. Plain lists of corners, built once. */
import { TAU } from '../core/math';
import { BOX, DEEP, sideTop, slotY, slotZ, THICK } from './place';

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

/**
 * The crate: position, normal, and whether it is a cut edge (then how far across its thickness, 0..1) or a face (-1). 7 numbers a corner.
 * From back to front, because glass is laid over what is behind it.
 */
export function boxMesh(): Float32Array {
  const out: number[] = [], { half, glass: t, front, back, low, high, floor } = BOX, w = half + t, long = front - back;
  type At = (x: number, y: number, z: number) => readonly [number, number, number];
  /** `down`: the outline has a straight foot at 0, and is filled in columns from there. Otherwise it is filled from its first corner. */
  const plate = (edge: readonly P2[], at: At, down = false): void => {
    const o = at(0, 0, 0), dir = (x: number, y: number, z: number): [number, number, number] => { const p = at(x, y, z), d = [p[0] - o[0], p[1] - o[1], p[2] - o[2]], l = Math.hypot(...d); return [d[0] / l, d[1] / l, d[2] / l]; };
    const v = (x: number, y: number, z: number, nor: readonly number[], where: number) => { out.push(...at(x, y, z), ...nor, where); }, n = edge.length, up = dir(0, 0, 1), under = dir(0, 0, -1), [ox, oy] = edge[0];
    for (let i = 0; i < n; i++) {
      const [ax, ay] = edge[i], [bx, by] = edge[(i + 1) % n], l = Math.hypot(bx - ax, by - ay) || 1, nor = dir((by - ay) / l, (ax - bx) / l, 0);
      const both = (p: readonly P2[]) => { for (const [x, y] of p) v(x, y, t / 2, up, -1); for (const [x, y] of [...p].reverse()) v(x, y, -t / 2, under, -1); };
      if (down) { if (ax !== bx && ay + by > 0) both([[ax, ay], [bx, by], [bx, 0], [ax, ay], [bx, 0], [ax, 0]]); } else if (i > 0 && i < n - 1) both([[ox, oy], [ax, ay], [bx, by]]);
      v(ax, ay, t / 2, nor, 0); v(ax, ay, -t / 2, nor, 1); v(bx, by, -t / 2, nor, 1); v(ax, ay, t / 2, nor, 0); v(bx, by, -t / 2, nor, 1); v(bx, by, t / 2, nor, 0);
    }
  };
  // Side walls: low in front, then up in one line to the back. See `ridge` in the shader.
  const profile: P2[] = [[0, 0], [long, 0]]; for (let i = 0; i <= 26; i++) { const x = long * (1 - i / 26); profile.push([x, sideTop(front - x)]); }
  const rise = (z: number) => floor + (slotY(DEEP) * -z) / -slotZ(DEEP);
  plate(rounded(-w, 0, w, high, [0, 0, 0.035, 0.035], 4), (x, y, z) => [x, y, back + z]);
  plate(rounded(-half, back, half, 0.03, [0, 0, 0, 0], 1), (x, y, z) => [x, rise(0.03 + back - y) + z, 0.03 + back - y]);
  plate(profile, (x, y, z) => [half + t / 2 + z, y, front - x], true);
  plate(profile, (x, y, z) => [-half - t / 2 + z, y, front - x], true);
  plate(rounded(-w, 0, w, low, [0, 0, 0.018, 0.018], 4), (x, y, z) => [x, y, front + z]);
  return new Float32Array(out);
}
