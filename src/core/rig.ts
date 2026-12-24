/**
 * The one camera, and the one world it looks at.
 *
 * The world: 1 unit is the side of an LP sleeve. The origin is a spot on the planet's surface, +Y points up from it, -Z is north, +X is east.
 * The planet hangs under the origin: its middle is at (0, -radius, 0). In orbit the camera looks straight down on the spot from far away, so the
 * planet is a globe with north up. Landed, it stands south of the spot, close and low, and looks at the crate that stands on the origin. So a dive
 * is only: come closer, and tilt. Nothing is faked between the two.
 */
import { clamp, damp, ease, invert, lerp, lerpLog, lookAt, mat4, multiply, perspective, project, RAD, set3, smooth, turn, vec3, type Mat4, type Vec3 } from './math';

export type Shot = {
  lon: number; lat: number; // what is under the origin
  radius: number;           // of the planet
  dist: number;             // from the eye to `target`
  pitch: number;            // degrees: 90 looks straight down, 0 is level with the ground
  yaw: number;              // degrees: positive steps to the east
  ty: number;               // height of the point it looks at
  fov: number;              // degrees, top to bottom
  sx: number; sy: number;   // moves the picture sideways and up, in half screens, to leave room for words
};
const KEYS = ['radius', 'dist', 'pitch', 'yaw', 'ty', 'fov', 'sx', 'sy'] as const;

export const ORBIT = { radius: 100, dist: 372, pitch: 90, yaw: 0, ty: 0, fov: 30, sx: 0, sy: 0 };
export const LANDED = { dist: 3.42, pitch: 20, yaw: 0, ty: 0.8, fov: 36, sx: 0, sy: 0 };
/** How large a country lies around the crate: its half width in units. Small places get a large planet, large ones a small planet. */
const AROUND = 4.4;
export const landingRadius = (halfSizeDegrees: number): number => clamp(AROUND / (Math.max(0.01, halfSizeDegrees) * RAD), 30, 900);

type Flight = { from: Shot; to: Shot; /** it goes to a place, and does not only come closer or leave */ turns: boolean; t: number; seconds: number; dive: number; /** 0..1, how far it is from one country to the next */ hop: number; done: () => void };

export class Rig {
  readonly now: Shot = { lon: 11, lat: 12, ...ORBIT };
  /** Matrices of this frame. `planet` takes a point on the unit sphere (see `sphere`) into the world. */
  readonly view = mat4(); readonly proj = mat4(); readonly viewProj = mat4(); readonly inverse = mat4(); readonly planet = mat4();
  readonly eye = vec3();
  /** Where the main light comes from, as a direction in the world with length 1. It hangs over my left shoulder and comes along with the camera, so the planet turns under a light that stands still. */
  readonly light = vec3();
  aspect = 1.6; near = 0.05; far = 1000;
  /** 0 in orbit, 1 at the crate. */
  landed = 0;
  /** Where small, constant corrections go: the pointer's parallax, a layout shift. They are eased in, never jump. */
  readonly nudge = { yaw: 0, pitch: 0, dist: 1, sx: 0, sy: 0, ty: 0 };
  private soft = { yaw: 0, pitch: 0, dist: 1, sx: 0, sy: 0, ty: 0 };
  private flight: Flight | null = null;
  private up = vec3(); private target = vec3();

  get flying(): boolean { return this.flight !== null; }

  /** Flies to a shot. A new flight starts from wherever the last one is, so it can be changed at any time. Resolves when it arrives; never if another takes over. One that names no place leaves lon and lat alone, so I can grab the planet while the camera still takes off. */
  fly(to: Partial<Shot>, seconds = 1.4, dive = 0): Promise<void> {
    // A planet of another size looks the same from the same number of its own radii away, so the size can change before the flight and nobody sees it.
    if (to.radius && this.landed < 0.02) { const k = to.radius / this.now.radius; this.now.radius *= k; this.now.dist *= k; }
    return new Promise((done) => {
      const goal = { ...this.now, ...to };
      if (seconds <= 0) { Object.assign(this.now, goal); this.flight = null; done(); return; }
      const far = Math.hypot(turn(this.now.lon, goal.lon) * Math.cos(((this.now.lat + goal.lat) / 2) * RAD), this.now.lat - goal.lat);
      this.flight = { from: { ...this.now }, to: goal, turns: to.lon !== undefined || to.lat !== undefined, t: 0, seconds, dive, hop: dive === 0 && this.landed > 0.5 && far > 0.5 ? clamp(0.25 + far / 80) : 0, done };
    });
  }
  /** Lets go of a flight, for example because I grab the planet. */
  stop(): void { this.flight = null; }

  /** Returns true while the camera moves. */
  update(dt: number): boolean {
    let moving = false;
    const f = this.flight;
    if (f) {
      moving = true; f.t = Math.min(1, f.t + dt / f.seconds);
      const t = f.t, s = this.now, a = f.from, b = f.to;
      // Turning comes first and tilting last, so the dive goes down onto the place and then levels out in front of it.
      const go = ease.sail(t), turned = f.dive > 0 ? ease.sail(clamp(t / 0.66)) : go;
      const tilted = f.dive > 0 ? ease.inOut(clamp((t - 0.24) / 0.76)) : f.dive < 0 ? ease.sail(clamp(t / 0.66)) : go;
      if (f.turns) { s.lon = a.lon + turn(a.lon, b.lon) * turned; s.lat = lerp(a.lat, b.lat, turned); }
      for (const k of KEYS) s[k] = lerp(a[k], b[k], k === 'pitch' || k === 'ty' || k === 'yaw' ? tilted : go);
      // From one country straight to the next: up, over, and down again. The further it is, the higher.
      const arc = f.hop ? Math.sin(Math.PI * go) ** 1.3 : 0;
      s.dist = lerpLog(a.dist, b.dist, go) * Math.exp(arc * (1.2 + 2.1 * f.hop)); s.pitch += arc * (22 + 34 * f.hop); s.radius = lerpLog(a.radius, b.radius, go);
      if (t === 1) { this.flight = null; f.done(); }
    }
    for (const k of ['yaw', 'pitch', 'dist', 'sx', 'sy', 'ty'] as const) {
      const was = this.soft[k], is = damp(was, this.nudge[k], 0.09, dt);
      this.soft[k] = Math.abs(is - this.nudge[k]) < 1e-5 ? this.nudge[k] : is;
      if (this.soft[k] !== was) moving = true;
    }
    this.place();
    return moving;
  }

  /** Works the matrices out from `now`. */
  place(): void {
    const s = this.now, n = this.soft, pitch = (s.pitch + n.pitch) * RAD, yaw = (s.yaw + n.yaw) * RAD, dist = s.dist * n.dist, ty = s.ty + n.ty;
    const cp = Math.cos(pitch), sp = Math.sin(pitch), sy = Math.sin(yaw), cy = Math.cos(yaw);
    set3(this.target, 0, ty, 0);
    set3(this.eye, dist * cp * sy, ty + dist * sp, dist * cp * cy);
    set3(this.up, -sp * sy, cp, -sp * cy);
    const h = dist / s.radius; // how high, in radii
    this.landed = smooth(0, 1, 1 - clamp(Math.log(Math.max(h, 1e-4) / 0.12) / Math.log(3.2 / 0.12)));
    this.near = Math.max(0.05, h > 0.3 ? dist * 0.55 : 0.05); this.far = dist + s.radius * 2.2 + 40;
    lookAt(this.view, this.eye, this.target, this.up);
    const v = this.view, [lx, ly, lz] = LIGHT; set3(this.light, v[0] * lx + v[1] * ly + v[2] * lz, v[4] * lx + v[5] * ly + v[6] * lz, v[8] * lx + v[9] * ly + v[10] * lz);
    perspective(this.proj, s.fov * RAD, this.aspect, this.near, this.far, s.sx + n.sx, s.sy + n.sy);
    multiply(this.viewProj, this.proj, this.view); invert(this.inverse, this.viewProj);
    // Unit sphere to world: turn the place to the top, make it as large as it is, hang it under the origin.
    const R = s.radius, l = s.lon * RAD, p = s.lat * RAD, cl = Math.cos(l), sl = Math.sin(l), c = Math.cos(p), i = Math.sin(p), m = this.planet;
    m[0] = R * cl; m[1] = R * c * sl; m[2] = R * i * sl; m[3] = 0;
    m[4] = 0; m[5] = R * i; m[6] = -R * c; m[7] = 0;
    m[8] = -R * sl; m[9] = R * c * cl; m[10] = R * i * cl; m[11] = 0;
    m[12] = 0; m[13] = -R; m[14] = 0; m[15] = 1;
  }

  /** The ray under a point of the screen (-1..1, up is positive). `dir` has length 1. */
  ray(nx: number, ny: number, from: Vec3, dir: Vec3): void {
    project(from, this.inverse, nx, ny, -1); project(dir, this.inverse, nx, ny, 1);
    dir[0] -= from[0]; dir[1] -= from[1]; dir[2] -= from[2]; const l = Math.hypot(dir[0], dir[1], dir[2]) || 1; dir[0] /= l; dir[1] /= l; dir[2] /= l;
  }
  /** Longitude and latitude under a point of the screen, or null when it misses the planet. */
  lonLatAt(nx: number, ny: number): [number, number] | null {
    const o = FROM, d = DIR, R = this.now.radius; this.ray(nx, ny, o, d);
    const y = o[1] + R, b = o[0] * d[0] + y * d[1] + o[2] * d[2], c = o[0] ** 2 + y ** 2 + o[2] ** 2 - R * R, q = b * b - c;
    if (q < 0) return null;
    const t = -b - Math.sqrt(q); if (t < 0) return null;
    // Back through the turn of the planet. Its matrix is a rotation times R, so the inverse is the transpose.
    const x = (o[0] + d[0] * t) / R, Y = (y + d[1] * t) / R, z = (o[2] + d[2] * t) / R, m = this.planet;
    const px = (m[0] * x + m[1] * Y + m[2] * z) / R, py = (m[4] * x + m[5] * Y + m[6] * z) / R, pz = (m[8] * x + m[9] * Y + m[10] * z) / R;
    return [Math.atan2(px, pz) / RAD, Math.asin(clamp(py, -1, 1)) / RAD];
  }
  /** Where a point of the world is on the screen: -1..1, and its depth. Behind the camera, depth is above 1. */
  onScreen(o: Vec3, x: number, y: number, z: number): Vec3 { return project(o, this.viewProj, x, y, z); }
}
const FROM = vec3(), DIR = vec3(), LIGHT = [-0.52, 0.7, 0.49] as const; // right, up, toward me

/** A place on the unit sphere. */
export const sphere = (o: Vec3 | number[], lon: number, lat: number, at = 0, r = 1): void => { const l = lon * RAD, p = lat * RAD, c = Math.cos(p) * r; o[at] = c * Math.sin(l); o[at + 1] = Math.sin(p) * r; o[at + 2] = c * Math.cos(l); };
export type { Mat4, Vec3 };
