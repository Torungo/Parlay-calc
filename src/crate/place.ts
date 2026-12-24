/**
 * Where things stand. One unit is the side of a sleeve. The crate's front sleeve stands on the origin and looks south, at the camera (see core/rig.ts).
 * Only numbers in, numbers out: nothing here moves by itself.
 */
import { phone } from '../core/director';
import type { Track } from '@shared/types';
import { clamp, lerp, RAD } from '../core/math';

/** A sleeve's board. */
export const THICK = 0.012;
/**
 * The crate: half its width inside, how thick its glass is, where its front wall and its back wall stand, how high they are, and the floor the sleeves stand on.
 * The floor rises to the back, as in the racks of a shop, so that every sleeve shows a finger's width above the one in front of it.
 * Between the front sleeve and the front wall is a gap: the ones I have flipped stand in there, sunk, leaning toward me.
 */
export const BOX = { half: 0.555, glass: 0.016, front: 0.27, back: -1.78, low: 0.235, high: 0.86, floor: 0.2 };
/** How high the side walls are at this distance: low in front, rising in one line to the back. */
export const sideTop = (z: number): number => { const s = clamp((-0.02 - z) / (-0.42 - BOX.back)); return BOX.low + (BOX.high - BOX.low) * s * s * (3 - 2 * s); };
/** This many sleeves can be told apart behind the front one, and this many of the flipped ones in front of it. */
export const DEEP = 60, FAN = 4;

/** The middle of a sleeve, how it is turned (radians: `a` tips its top toward me, `b` turns its face to the right, `c` rolls it, `r` turns it over around its own upright axis), and its size. */
export type Pose = { x: number; y: number; z: number; a: number; b: number; c: number; r: number; k: number };
export const pose = (): Pose => ({ x: 0, y: 0, z: 0, a: 0, b: 0, c: 0, r: 0, k: 1 });

/** How far back the sleeve `u` places behind the front one stands, and how much higher. Loose in front, as if a hand had just been in there, and close together at the back. */
export const slotZ = (u: number): number => -(0.0165 * u + 0.62 * (1 - Math.exp(-u / 9)));
export const slotY = (u: number): number => 0.0019 * u + 0.2 * (1 - Math.exp(-u / 9));
/** How far it leans back, in radians. */
export const slotLean = (u: number): number => -(11 + 3.5 * (1 - Math.exp(-Math.max(0, u) / 7))) * RAD;

// The way of a sleeve that is flipped, from 0 (standing) to 1 (in the gap): its top edge swings toward me and comes down, then it slides into the gap. Height and distance of the top edge, and the tip in degrees, at equal steps.
const OVER_Y = [1.182, 1.09, 0.8, 0.45, 0.228], OVER_Z = [-0.191, 0.2, 0.47, 0.36, 0.062], OVER_A = [-11, 15, 34, 30, 13];
/** A smooth line through the numbers, straight on beyond both ends. */
export function along(p: readonly number[], t: number): number {
  const n = p.length - 1, x = t * n, i = clamp(Math.floor(x), 0, n - 1), s = x - i, a = p[i], b = p[i + 1];
  const u = i ? (b - p[i - 1]) / 2 : (b - a), v = i < n - 1 ? (p[i + 2] - a) / 2 : b - a;
  if (s < 0) return a + u * s; if (s > 1) return b + v * (s - 1);
  const q = s * s, w = q * s; return (2 * w - 3 * q + 1) * a + (w - 2 * q + s) * u + (3 * q - 2 * w) * b + (w - q) * v;
}
/**
 * A sleeve in the crate. `u`: places behind the front, or below 0 how many have been flipped after this one. `f`: tipped over (0 standing, 1 in the gap).
 * `up`: risen out of the ground. `lift`: pulled up by the pointer. `room`: how much space there is between them, 1 or less.
 */
export function inCrate(o: Pose, u: number, f: number, up: number, lift: number, room: number): void {
  const back = Math.max(0, u), q = Math.max(0, -u), g = clamp(f), sunk = Math.max(0, q - FAN + 1);
  // The ones in the gap make room for the next: they lean further over, and the last ones go down for good.
  const a = (along(OVER_A, f) + g * (5.5 * Math.min(q, FAN))) * RAD + (slotLean(back) - slotLean(0)) * (1 - g), c = Math.cos(a), s = Math.sin(a);
  const y = along(OVER_Y, f) + slotY(back) * room - g * (0.007 * q + 0.3 * sunk) - (1 - up) * 1.5, z = along(OVER_Z, f) + slotZ(back) * room + (Math.sin(slotLean(back)) - Math.sin(slotLean(0))) * (1 - g) + g * 0.043 * Math.min(q, FAN + 1);
  o.x = 0; o.y = y - c * (0.5 - lift); o.z = z - s * (0.5 - lift); o.a = a; o.b = 0; o.c = 0; o.r = 0; o.k = 1;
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
    const left = w * 0.468, right = w - clamp(w * 0.033, 20, 56), room = right - left, a = Math.min(h * 0.57, room / 1.54), b = Math.min(h * 0.66, room);
    o.size = lerp(b, a, open); o.x = lerp(left + room * 0.5, left + (room - a * 1.54) / 2 + a / 2, open); o.y = h * 0.485;
  } else {
    const { top, bottom } = phone(w, h), room = bottom - top, a = Math.min(w * 0.62, room * 0.94), b = Math.min(w * 0.9, room);
    o.size = lerp(b, a, open); o.x = lerp(w / 2, w / 2 - a * 0.265, open); o.y = top + Math.min(room / 2, w * 0.46);
  }
}

/** The wall: how many sleeves stand above each other (or beside each other on a phone), and the size of one and of the step to the next, in CSS pixels. */
export type Grid = { across: boolean; lanes: number; size: number; step: number; mid: number };
export function wallGrid(o: Grid, w: number, h: number, wide: boolean): void {
  o.across = wide; o.lanes = wide || w > 560 ? 3 : 2;
  if (wide) { const room = h - 96 - 34; o.step = room / 3; o.size = o.step * 0.9; o.mid = 96 + room / 2; } else { o.step = (w - 24) / o.lanes; o.size = o.step * 0.93; o.mid = w / 2; }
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

/** Where the bands between the songs are on a side, from the rim (1) to the middle: each song takes as much of it as it is long. `inner`: where the music ends. */
export function gapsOf(tracks: readonly Track[] | null | undefined, inner: number, single: boolean): number[] {
  const side = (t: Track) => /^[A-Z]+/i.exec(t.position)?.[0].toUpperCase() ?? '', first = tracks?.length ? tracks.filter((t) => side(t) === side(tracks[0])) : null;
  const long = (first ?? Array.from({ length: single ? 1 : 5 }, () => null)).map((t) => { const m = /^(\d+):(\d\d)$/.exec(t?.duration ?? ''); return m ? Number(m[1]) * 60 + Number(m[2]) : 0; }), known = long.filter(Boolean), usual = known.length ? known.reduce((n, x) => n + x, 0) / known.length : 1;
  const parts = long.slice(0, 15).map((x) => x || usual), all = parts.reduce((n, x) => n + x, 0); let at = 0;
  return parts.slice(0, -1).map((x) => { at += x; return 0.972 - (0.972 - inner) * (at / all); });
}
