/** How the planet turns: by hand, thrown, and to a surprise. Plain numbers, no drawing. Longitude and latitude are those of the spot that faces me, in degrees. */
import type { Rig } from '../core/rig';
import { clamp, dot, normalize, RAD, set3, turn, vec3, type Vec3 } from '../core/math';

/** The planet never tips further than this, so north stays up. Far enough to look down on the label. */
export const TILT = 84;
export type Facing = { lon: number; lat: number };

const from = vec3(), dir = vec3(), axis = vec3(), side = vec3();
/**
 * The point of the ball under the pointer, as a direction from its middle. Close to the edge of the ball, and beyond it, where there is nothing
 * to touch, it goes on around the back, less and less, so a drag that leaves the planet keeps turning it.
 */
export function touch(o: Vec3, rig: Rig, nx: number, ny: number): void {
  const R = rig.now.radius; rig.ray(nx, ny, from, dir); from[1] += R;
  const far = Math.hypot(from[0], from[1], from[2]); set3(axis, from[0] / far, from[1] / far, from[2] / far);
  const b = dot(from, dir), s = Math.sqrt(Math.max(0, far * far - b * b)) / R; // how far from the middle of the ball the ray passes, in radii
  set3(side, from[0] - b * dir[0], from[1] - b * dir[1], from[2] - b * dir[2]); const k = dot(side, axis); set3(side, side[0] - k * axis[0], side[1] - k * axis[1], side[2] - k * axis[2]);
  if (s < 1e-6) { set3(o, axis[0], axis[1], axis[2]); return; }
  normalize(side); const edge = 0.92, at = (x: number): number => Math.asin(x) - Math.asin((x * R) / far), a = s < edge ? at(s) : at(edge) + 1.2 * (1 - Math.exp((edge - s) * 1.6));
  const c = Math.cos(a), i = Math.sin(a); set3(o, c * axis[0] + i * side[0], c * axis[1] + i * side[1], c * axis[2] + i * side[2]);
}
/** Which place on the planet lies in that direction. */
export function placeAt(o: Facing, rig: Rig, q: Vec3): void {
  const m = rig.planet, R = rig.now.radius;
  const x = (m[0] * q[0] + m[1] * q[1] + m[2] * q[2]) / R, y = (m[4] * q[0] + m[5] * q[1] + m[6] * q[2]) / R, z = (m[8] * q[0] + m[9] * q[1] + m[10] * q[2]) / R;
  o.lon = Math.atan2(x, z) / RAD; o.lat = Math.asin(clamp(y, -1, 1)) / RAD;
}
/** Turns the planet so that the place I hold lies in the direction of my finger, with north still up. */
export function follow(now: Facing, held: Facing, q: Vec3): void {
  const c = Math.cos(held.lat * RAD), s = Math.sin(held.lat * RAD), away = clamp(q[0] / Math.max(c, 1e-4), -0.999, 0.999);
  const over = Math.cos((held.lon - now.lon) * RAD) < 0; // I hold a place beyond the pole
  const d = over ? 180 - Math.asin(away) / RAD : Math.asin(away) / RAD, u = c * Math.cos(d * RAD);
  now.lon = held.lon - d; const lat = (Math.atan2(s, u) + Math.atan2(q[2], q[1])) / RAD;
  now.lat = clamp(now.lat + turn(now.lat, lat), -TILT, TILT); // the shorter way: a pull over the pole must not end at the other one
}

/** Thrown up to speed, two turns, and braked so that it stops on the spot. Starts with the speed it has. */
export const SPIN = 1.85;
export class Spin {
  private t = 0; private way: number; private lon: number; private lat: number;
  constructor(now: Facing, private to: Facing, private speed: number) {
    this.lon = now.lon; this.lat = now.lat;
    // The planet turns to the east, so what faces me moves west. Never less than one and a half times round.
    const short = turn(now.lon, to.lon); this.way = short - (short > 180 - 1e-9 ? 360 : 0) - 720; if (this.way > -540) this.way -= 360;
  }
  get left(): number { return SPIN - this.t; }
  /** Degrees per second right now, for the blur. */
  rate = 0;
  /** Returns false when it has come to rest. */
  step(now: Facing, dt: number): boolean {
    this.t = Math.min(SPIN, this.t + dt); const was = now.lon, t = this.t / SPIN, k = (1 - t) ** 4;
    // Speed first rises quickly, then falls for a long time, the way a hand throws a platter and the brake takes it.
    const gone = 10 * t ** 2 - 20 * t ** 3 + 15 * t ** 4 - 4 * t ** 5, l = clamp((t - 0.25) / 0.75);
    now.lon = this.lon + this.way * gone + this.speed * SPIN * t * k; now.lat = this.lat + (this.to.lat - this.lat) * l * l * (3 - 2 * l);
    if (dt > 0) this.rate = (now.lon - was) / dt;
    return this.t < SPIN;
  }
}
