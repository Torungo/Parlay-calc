/**
 * Where a sleeve stands in the crate, as a function of one number: d = its index minus the crate's
 * continuous position. d > 0 stands behind, 0 is held up toward me, d < 0 has been flipped forward.
 * Lengths are in sleeve widths. y is up, z is toward me, lean > 0 tips the top away from me.
 *
 * Every sleeve is projected on its own with the same camera instead of living in a preserve-3d scene:
 * paint order is then simply the crate order, and an opacity on a sleeve cannot flatten anything.
 */
export const CAMERA = { pitch: 25, distance: 3.7, rise: 1.18 };
export const CRATE = { width: 1.2, height: 0.38, front: 0.52, back: -1.27 };
const RAD = Math.PI / 180;

export type Pose = { x: number; y: number; z: number; lean: number; roll: number; shade: number; opacity: number };

const mix = (a: number, b: number, t: number) => a + (b - a) * t;
const smooth = (t: number) => t * t * (3 - 2 * t);

const behind = (d: number) => {
  const u = 1 - Math.exp(-d / 5.5); // sleeves pack closer toward the back, so the crate has an end
  return { y: 0, z: -0.2 - 0.95 * u, lean: 9 - 2 * u, shade: 0.08 + 0.7 * (1 - Math.exp(-d / 6)) };
};
const held = { y: 0.15, z: 0.08, lean: CAMERA.pitch * 0.94, shade: 0 };
const flipped = (k: number) => {
  const v = 1 - Math.exp(-(k - 1) / 2.4);
  return { y: -0.05 * v, z: 0.33 + 0.05 * v, lean: -(34 + 3 * v), shade: 0.34 + 0.4 * v }; // the pile rests on the front board, its top edges just over the rim
};

/** jitter is -1..1 and differs per sleeve: nobody files records perfectly straight. It fades out in the hand. */
export function pose(d: number, jitter = 0): Pose {
  let p: { y: number; z: number; lean: number; shade: number }, loose = 1;
  if (d >= 1) p = behind(d);
  else if (d >= 0) {
    const t = smooth(1 - d), b = behind(d);
    p = { y: mix(b.y, held.y, t), z: mix(b.z, held.z, t), lean: mix(b.lean, held.lean, t), shade: mix(b.shade, held.shade, t) };
    loose = 1 - t;
  } else if (d > -1) {
    const t = -d, f = flipped(1), s = smooth(t);
    // The top swings over first, then the sleeve drops onto the pile.
    p = { y: mix(held.y, f.y, t * t), z: mix(held.z, f.z, s), lean: mix(held.lean, f.lean, s), shade: mix(0, f.shade, s) };
    loose = s;
  } else p = flipped(-d);
  return { ...p, x: jitter * 0.012 * loose, roll: jitter * 0.55 * loose, opacity: d < -4 ? Math.max(0, 5 + d) : 1 };
}

const n = (v: number) => v.toFixed(2);
/** --cx and --cy turn the whole crate a little with the mouse. Every part reads them, so everything stays in one space. */
const camera = (size: number) => `perspective(${n(CAMERA.distance * size)}px) translate3d(0,${n(CAMERA.rise * size)}px,0) rotateX(calc(${-CAMERA.pitch}deg + var(--cx, 0deg))) rotateY(var(--cy, 0deg))`;

/** For an element of size x size, positioned at the scene origin with transform-origin 0 0. */
export const sleeveTransform = (p: Pose, size: number): string =>
  `${camera(size)} translate3d(${n(p.x * size)}px,${n(-p.y * size)}px,${n(p.z * size)}px) rotateX(${p.lean.toFixed(3)}deg) rotateZ(${p.roll.toFixed(3)}deg) translate(-50%,-100%)`;

/** A flat board of the crate. The element's top left corner lands on (x, y, z), then turns around it. */
export const boardTransform = (size: number, x: number, y: number, z: number, turn = ''): string =>
  `${camera(size)} translate3d(${n(x * size)}px,${n(-y * size)}px,${n(z * size)}px) ${turn}`;

/** Screen position, relative to the scene origin, of a point in the crate. Used to fit the stage. */
export function project(x: number, y: number, z: number): { x: number; y: number } {
  const a = -CAMERA.pitch * RAD, Y = -y;
  const sy = Y * Math.cos(a) - z * Math.sin(a) + CAMERA.rise, sz = Y * Math.sin(a) + z * Math.cos(a);
  const k = CAMERA.distance / (CAMERA.distance - sz);
  return { x: x * k, y: sy * k };
}
/** Screen y of a sleeve's top edge. */
export function topEdge(p: Pose): number {
  const a = p.lean * RAD;
  return project(0, p.y + Math.cos(a), p.z - Math.sin(a)).y;
}
