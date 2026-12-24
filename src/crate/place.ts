/**
 * Where things stand. One unit is the side of a sleeve. The crate's front sleeve stands on the origin and looks south, at the camera (see core/rig.ts).
 * Only numbers in, numbers out: nothing here moves by itself.
 */
import { clamp, lerp, RAD } from '../core/math';

/** A sleeve's board. */
export const THICK = 0.012;
/** The crate: half its width inside, how thick its glass is, where it begins and ends, how high its walls are in front and at the back. */
export const BOX = { half: 0.56, glass: 0.015, front: 0.105, back: -1.5, low: 0.17, high: 0.5, floor: 0.035 };
/** This many sleeves can be told apart behind the front one. */
export const DEEP = 60;

/** The middle of a sleeve, how it is turned (radians: `a` tips its top toward me, `b` turns its face to the right, `c` rolls it, `r` turns it over around its own upright axis), and its size. */
export type Pose = { x: number; y: number; z: number; a: number; b: number; c: number; r: number; k: number };
export const pose = (): Pose => ({ x: 0, y: 0, z: 0, a: 0, b: 0, c: 0, r: 0, k: 1 });

/** Where the bottom edge of the sleeve `u` places behind the front one stands. Opened up in front, as if a hand had just been in there, and close together at the back. */
export const slotZ = (u: number): number => (u < 0 ? -u * 0.05 : -(0.0205 * u + 0.1 * (1 - Math.exp(-u / 3))));
/** How far it leans back, in radians. The front one stands up to look at me. */
export const slotLean = (u: number): number => -(5 + 9 * (1 - Math.exp(-Math.max(0, u) / 4.5))) * RAD;

// The way over the front wall and down: height of the bottom edge, how far in front, how far it has tipped. At equal steps from 0 (standing) to 1 (gone).
const OVER_Y = [0, 0.1, 0.075, -0.33, -1.12], OVER_Z = [0, 0.06, 0.2, 0.36, 0.45], OVER_A = [0, 16, 44, 70, 88];
/** A smooth line through the numbers, straight on beyond both ends. */
export function along(p: readonly number[], t: number): number {
  const n = p.length - 1, x = t * n, i = clamp(Math.floor(x), 0, n - 1), s = x - i, a = p[i], b = p[i + 1];
  const u = i ? (b - p[i - 1]) / 2 : (b - a), v = i < n - 1 ? (p[i + 2] - a) / 2 : b - a;
  if (s < 0) return a + u * s; if (s > 1) return b + v * (s - 1);
  const q = s * s, w = q * s; return (2 * w - 3 * q + 1) * a + (w - 2 * q + s) * u + (3 * q - 2 * w) * b + (w - q) * v;
}
/** How high the front sleeve is lifted out, so that the wall does not cover it. */
export const RAISE = 0.1;
/** A sleeve in the crate: `u` places behind the front, `f` tipped over (0 standing, 1 gone), `up` risen out of the ground, `lift` pulled up by the pointer. */
export function inCrate(o: Pose, u: number, f: number, up: number, lift: number): void {
  const first = clamp(1 - u, 0, 1.2) * (1 - clamp(f * 3)), lean = slotLean(u);
  const a = lean + along(OVER_A, f) * RAD, y = BOX.floor + first * RAISE + along(OVER_Y, f) - (1 - up) * 1.3, z = slotZ(u) + along(OVER_Z, f), c = Math.cos(a), s = Math.sin(a), h = 0.5 + lift;
  o.x = 0; o.y = y + c * h; o.z = z + s * h; o.a = a; o.b = 0; o.c = 0; o.r = 0; o.k = 1;
}

/** Between two poses. `t` may swing a little past the ends. */
export function blend(o: Pose, a: Pose, b: Pose, t: number): void {
  o.x = lerp(a.x, b.x, t); o.y = lerp(a.y, b.y, t); o.z = lerp(a.z, b.z, t); o.a = lerp(a.a, b.a, t); o.b = lerp(a.b, b.b, t); o.c = lerp(a.c, b.c, t); o.r = lerp(a.r, b.r, t); o.k = lerp(a.k, b.k, t);
}

/** Parts of the screen, in CSS pixels: a middle and the side of a sleeve. */
export type Spot = { x: number; y: number; size: number };
/** Where the pulled sleeve hangs. `open` 1: the disc is out and needs room to its right. 0: only the sleeve, a little larger, to read the back. */
export function pulledSpot(o: Spot, w: number, h: number, wide: boolean, open: number): void {
  if (wide) { // to the right of the words, see the layout in the brief
    const left = w * 0.41 + w * 0.02, right = w - clamp(w * 0.033, 20, 56), room = right - left, a = Math.min(h * 0.62, room / 1.54), b = Math.min(h * 0.7, room);
    o.size = lerp(b, a, open); o.x = lerp(left + room * 0.5, left + (room - a * 1.54) / 2 + a / 2, open); o.y = h * 0.485;
  } else {
    const a = Math.min(w * 0.62, h * 0.36), b = Math.min(w * 0.9, h * 0.44);
    o.size = lerp(b, a, open); o.x = lerp(w / 2, w / 2 - a * 0.265, open); o.y = h * 0.31;
  }
}

/** The wall: how many sleeves stand above each other (or beside each other on a phone), and the size of one and of the step to the next, in CSS pixels. */
export type Grid = { across: boolean; lanes: number; size: number; step: number; mid: number };
export function wallGrid(o: Grid, w: number, h: number, wide: boolean): void {
  o.across = wide; o.lanes = wide ? 3 : 2;
  if (wide) { const room = h - 96 - 34; o.step = room / 3; o.size = o.step * 0.9; o.mid = 96 + room / 2; } else { o.step = (w - 24) / 2; o.size = o.step * 0.93; o.mid = w / 2; }
}
/** The furthest the wall can be moved, both ways, counted in steps. All of a small deck stays in the middle. */
export function wallEnds(n: number, g: Grid, w: number, h: number): [number, number] {
  const rows = Math.ceil(n / g.lanes), seen = (g.across ? w : h) / g.step, half = seen / 2 - (g.across ? 0.72 : 1.1), mid = (rows - 1) / 2;
  return rows - 1 <= half * 2 ? [mid, mid] : [half, rows - 1 - half];
}

/** The three rows of a pose's matrix: right, up, front, and where the middle is. */
export function matrix(m: Float32Array, o: Pose): void {
  const ca = Math.cos(o.a), sa = Math.sin(o.a), cb = Math.cos(o.b), sb = Math.sin(o.b), cc = Math.cos(o.c), sc = Math.sin(o.c), cr = Math.cos(o.r), sr = Math.sin(o.r), k = o.k;
  // Rolled, then turned over, then tipped, then turned to the side.
  const col = (i: number, x: number, y: number, z: number): void => { const u = x * cr + z * sr, w = z * cr - x * sr, v = y * ca - w * sa, q = y * sa + w * ca; m[i] = (u * cb + q * sb) * k; m[4 + i] = v * k; m[8 + i] = (q * cb - u * sb) * k; };
  col(0, cc, sc, 0); col(1, -sc, cc, 0); col(2, 0, 0, 1); m[3] = o.x; m[7] = o.y; m[11] = o.z;
}
