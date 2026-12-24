/** The sleeves: which ones there are, what each of them is doing, and from that where each of them is in this moment. */
import type { Rec } from '@shared/types';
import { clamp, lerp, Spring, type Vec3, vec3 } from '../core/math';
import type { Rig } from '../core/rig';
import type { Look, Pictures } from './pictures';
import { random } from './pixels';
import { blend, DEEP, type Grid, FAN, inCrate, matrix, type Pose, pose, pulledSpot, type Spot, wallEnds, wallGrid } from './place';
import { Riffle } from './riffle';

/** Numbers per sleeve for the graphics card, see SLEEVE_V. */
export const STRIDE = 32;
/** No more than this many are ever drawn at once. */
export const MOST = 160;
/** How far from the camera the wall hangs, and how strongly it is curved (the radius). */
const WALL = 4.1, BEND = 6;
/** How far the disc comes out: a good half. */
export const OUT = 0.555;

export type Tab = { x: number; rgb: readonly [number, number, number] };
/** Everything the sleeves have to know about what is going on. */
export type Scene = { pulled: boolean; turned: boolean; walled: boolean; w: number; h: number; wide: boolean; /** how far apart the sleeves may stand */ pack: number; /** the pointer, -1 to 1 */ px: number; py: number };

export class Sleeve {
  rec!: Rec; look!: Look;
  /** Its number in the deck. */
  i = 0;
  // Each a little different, so that it looks like a crate somebody has been through.
  dx = 0; dy = 0; da = 0; dc = 0; seed = 0;
  readonly flip = new Spring(0, 2.2, 0.84); readonly slot = new Spring(0, 4.2, 0.72); readonly lift = new Spring(0, 3.4, 0.62); readonly up = new Spring(0, 1.7, 0.74);
  readonly wall = new Spring(0, 1.8, 0.88); readonly out = new Spring(0, 1.8, 0.82); readonly disc = new Spring(0, 1.7, 0.8); readonly turn = new Spring(0, 1.45, 0.82); readonly tab = new Spring(0, 3.2, 0.5);
  /** Seconds until it rises or falls, and until it goes to the wall or back. */
  wait = 0; ripple = 0;
  /** It belongs to a deck that is on its way out. */
  gone = false; private speed = 0;
  /** How far its pictures have come up. */
  shown = 0; near = 0; light = 0;
  mark: Tab | null = null;
  readonly at = pose();
  /** The three rows of its matrix. */
  readonly m = new Float32Array(12);
  readonly springs: readonly Spring[] = [this.flip, this.slot, this.lift, this.up, this.wall, this.out, this.disc, this.turn, this.tab];

  use(rec: Rec, look: Look, i: number): this {
    const r = random(rec.id * 31 + 7); this.rec = rec; this.look = look; this.i = i; this.seed = r(); this.dx = (r() - 0.5) * 0.036; this.dy = (r() - 0.5) * 2; this.da = (r() - 0.5) * 2; this.dc = (r() - 0.5) * 0.02;
    for (const s of this.springs) s.jump(0);
    this.slot.freq = 3.7 + r() * 1.1; this.wait = this.ripple = this.speed = 0; this.gone = false; this.mark = null; this.shown = look.cover.layer >= 0 ? 1 : 0; this.near = 0; this.light = 0; return this;
  }
  /** Falls through the ground. Returns false when it is gone. */
  fall(dt: number): boolean { if ((this.wait -= dt) > 0) return true; this.speed += 9.5 * dt; this.up.jump(this.up.x - this.speed * dt); return this.up.x > 0; }
}

/** A copy of a sleeve on its way to the button at the top. */
type Flight = { look: Look; seed: number; t: number; from: Pose; at: Pose; /** from and to on the screen, in CSS pixels */ a: Spot; b: Spot; far: number; done: () => void };
/** Seconds from the crate to the button. */
const FLIGHT = 0.65;

const B = pose(), C = pose(), SPOT: Spot = { x: 0, y: 0, size: 0 }, HIT = vec3(), EYE = vec3(), DIR = vec3();
const GRID: Grid = { across: true, lanes: 3, size: 0, step: 1, mid: 0 };

export class Bin {
  readonly riffle = new Riffle();
  /** The crate itself: 0 below the ground, 1 standing. */
  readonly box = new Spring(0, 1.9, 0.8);
  /** The crate should be there. Under the wall it gets out of the way. */
  raised = false;
  /** How far the rest of the room has stepped back while a record is pulled out. */
  readonly dim = new Spring(0, 2, 1);
  /** A push: above 0 the front one tips toward me, below 0 the stack is pressed back. */
  readonly knock = new Spring(0, 3.1, 0.34);
  /** Where on the wall I am, in steps, and the sideways pull of a finger on the pulled sleeve, in pixels. */
  readonly scroll = new Spring(0, 2, 1); readonly swipe = new Spring(0, 2.6, 0.8);
  deck: readonly Rec[] = []; by: (Sleeve | null)[] = [];
  hover: Sleeve | null = null;
  readonly data = new Float32Array(MOST * STRIDE); count = 0;
  /** The first so many are seen in the ground. */
  near = 0;
  readonly flights: Flight[] = [];
  private falling: Sleeve[] = []; private pool: Sleeve[] = []; private standing = false;
  constructor(private pictures: Pictures, private rig: Rig, private calm: boolean, private tabOf: (r: Rec) => Tab | null) {}

  get front(): Sleeve | null { return this.by[this.riffle.front] ?? null; }

  // ---------- Which sleeves there are ----------
  /** A new deck: the old one falls through the ground, the new one comes up from front to back. */
  deal(deck: readonly Rec[], front: number): void {
    const had = this.drop(); this.deck = deck; this.by = new Array(deck.length).fill(null); this.riffle.last = Math.max(0, deck.length - 1); this.riffle.jump(front); this.standing = true; this.hover = null;
    this.fill(front); const first = had ? 0.2 : this.box.x < 0.5 ? 0.12 : 0;
    for (const s of this.by) if (s) { s.up.jump(0); s.wait = first + 0.46 * (1 - Math.exp(-Math.abs(s.i - front) / 13)); }
  }
  /** The same deck with something added, taken out or moved. What stays is told apart by its record and goes to its new place. */
  change(deck: readonly Rec[], front: number): void {
    const was = new Map<number, Sleeve>(); for (const s of this.by) if (s) was.set(s.rec.id, s);
    this.deck = deck; this.riffle.last = Math.max(0, deck.length - 1); this.riffle.jump(front);
    this.by = deck.map((r, i) => { const s = was.get(r.id); if (!s) return null; was.delete(r.id); s.i = i; return s; });
    for (const s of was.values()) { s.gone = true; s.wait = 0; this.falling.push(s); }
    this.standing = true; this.fill(front, true);
  }
  /** Everything goes down. Returns whether there was anything. */
  drop(): boolean {
    let any = false; const front = this.riffle.at;
    for (const s of this.by) if (s) { any = true; s.gone = true; s.wait = Math.min(0.16, Math.abs(s.i - front) * 0.005); s.out.to = s.wall.to = s.disc.to = s.turn.to = s.lift.to = 0; this.falling.push(s); }
    this.by = []; this.deck = []; this.hover = null; this.standing = false; return any;
  }
  /** Makes sure that the sleeves around `front` are there, and lets go of the ones far away. */
  private fill(front: number, rising = false): void {
    const lo = Math.max(0, front - 12), hi = Math.min(this.deck.length - 1, front + DEEP);
    for (let i = lo; i <= hi; i++) this.need(i, rising);
  }
  private need(i: number, rising = false): Sleeve {
    let s = this.by[i]; if (s) return s;
    const rec = this.deck[i]; s = (this.pool.pop() ?? new Sleeve()).use(rec, this.pictures.of(rec), i); this.by[i] = s;
    const off = i - this.riffle.at; s.slot.jump(off > 0 ? off : Math.min(0, off + 1)); s.flip.jump(clamp(-off)); s.up.jump(rising ? 0 : 1); s.wall.jump(this.wallOn ? 1 : 0); s.mark = this.tabOf(rec); s.tab.jump(s.mark ? 1 : 0); return s;
  }
  private free(s: Sleeve): void { if (this.pool.length < 90) this.pool.push(s); if (this.hover === s) this.hover = null; }
  /** Looks up the tabs again, after something was saved or taken out. */
  retab(): void { for (const s of this.by) if (s) { const t = this.tabOf(s.rec); if (t) s.mark = t; s.tab.to = t ? 1 : 0; } }

  // ---------- The wall ----------
  private wallOn = false;
  grid(v: Scene): Grid { wallGrid(GRID, v.w, v.h, v.wide); return GRID; }
  ends(v: Scene): [number, number] { return wallEnds(this.deck.length, this.grid(v), v.w, v.h); }
  /** Up on the wall, or back. In a ripple that starts at the front sleeve. */
  hang(on: boolean, v: Scene): void {
    this.wallOn = on; this.hover = null; const { front } = this.riffle, g = this.grid(v);
    if (on) { const [lo, hi] = this.ends(v); this.scroll.jump(clamp(Math.floor(front / g.lanes), lo, hi)); this.wallNeed(v); }
    for (const s of this.by) if (s) s.ripple = Math.min(0.26, Math.abs(s.i - front) * 0.011);
  }
  /** Moves along the wall until this sleeve can be seen, and marks it. */
  show(i: number, v: Scene): void { const g = this.grid(v), [lo, hi] = this.ends(v), row = Math.floor(i / g.lanes), half = Math.max(0, (g.across ? v.w : v.h) / g.step / 2 - 1); this.need(i); this.hover = this.by[i]; this.scroll.freq = 1.7; this.scroll.to = clamp(clamp(this.scroll.to, row - half, row + half), lo, hi); }
  private wallNeed(v: Scene): void { const g = this.grid(v), half = (g.across ? v.w : v.h) / g.step / 2 + 1.2, lo = Math.max(0, Math.floor(this.scroll.x - half) * g.lanes), hi = Math.min(this.deck.length - 1, Math.ceil(this.scroll.x + half + 1) * g.lanes); for (let i = lo; i <= hi; i++) this.need(i); }

  // ---------- Where things are ----------
  /** A point of the screen, `d` in front of the camera, and turned to face it. `bend`: how far along the curve of the wall, in units. */
  private facing(o: Pose, x: number, y: number, d: number, v: Scene, bend = 0, across = true): void {
    const { rig } = this, p = rig.proj, m = rig.view, phi = bend / BEND, z = -d + BEND * (1 - Math.cos(phi));
    let X = (((x / v.w) * 2 - 1 + p[8]) * d) / p[0], Y = ((1 - (y / v.h) * 2 + p[9]) * d) / p[5]; if (bend) { if (across) X = BEND * Math.sin(phi) + X; else Y = -BEND * Math.sin(phi) + Y; }
    o.x = rig.eye[0] + m[0] * X + m[1] * Y + m[2] * z; o.y = rig.eye[1] + m[4] * X + m[5] * Y + m[6] * z; o.z = rig.eye[2] + m[8] * X + m[9] * Y + m[10] * z;
    o.a = -Math.asin(m[6]) - (across ? 0 : phi); o.b = Math.atan2(m[2], m[10]); o.c = 0; o.r = across ? -phi : 0;
  }
  private onWall(o: Pose, i: number, v: Scene): boolean {
    const g = GRID, row = Math.floor(i / g.lanes), lane = (i % g.lanes) - (g.lanes - 1) / 2, away = row - this.scroll.x, unit = (2 * WALL) / this.rig.proj[5] / v.h; // world units per pixel at the wall
    const x = g.across ? v.w / 2 : g.mid + lane * g.step, y = g.across ? g.mid + lane * g.step : v.h * 0.47;
    this.facing(o, x, y, WALL, v, away * g.step * unit, g.across); o.k = g.size * unit; return Math.abs(away) * g.step < (g.across ? v.w : v.h) * 0.5 + g.step;
  }
  private pulled(o: Pose, s: Sleeve, v: Scene): void {
    pulledSpot(SPOT, v.w, v.h, v.wide, 1 - clamp(s.turn.x)); const { eye } = this.rig, full = (this.rig.proj[5] * v.h) / (2 * SPOT.size), d = Math.min(full, 0.68 * Math.hypot(eye[0], eye[1], eye[2])), x = SPOT.x + this.swipe.x; // always nearer than the crate
    this.facing(o, x, SPOT.y, d, v); o.k = d / full; const nx = (x / v.w) * 2 - 1, ny = 1 - (SPOT.y / v.h) * 2;
    o.a -= clamp(v.py - ny, -1, 1) * 0.1; o.r = clamp(v.px - nx, -1, 1) * 0.15 + this.swipe.x * 0.0011;
  }

  // ---------- Time ----------
  /** Moves everything on. Returns true while something moves. */
  update(dt: number, v: Scene): boolean {
    const { riffle, knock, calm } = this, held = riffle.held; this.grid(v);
    let moving = riffle.step(dt); const at = riffle.at, front = riffle.front;
    moving = this.box.step(dt) || moving; moving = knock.step(dt) || moving; moving = this.scroll.step(dt) || moving; moving = this.swipe.step(dt) || moving;
    this.dim.to = v.pulled ? 1 : 0; moving = this.dim.step(dt) || moving; this.box.to = this.raised && !this.wallOn ? 1 : 0; if (calm) { this.box.jump(this.box.to); knock.jump(0); }
    if (riffle.skipped) for (let i = 0; i < this.by.length; i++) { const s = this.by[i]; if (s && (i < at - 12 || i > at + DEEP)) { this.by[i] = null; this.free(s); } }
    if (this.standing) { this.fill(front); if (this.wallOn) this.wallNeed(v); }
    for (let i = 0; i < this.by.length; i++) {
      const s = this.by[i]; if (!s) continue; const far = i - at, out = v.pulled && i === front;
      if (s.wait > 0) { s.wait -= dt; moving = true; } else s.up.to = 1;
      if (s.ripple > 0) { s.ripple -= dt; moving = true; } else s.wall.to = this.wallOn ? 1 : 0;
      s.out.to = out ? 1 : 0; s.turn.to = out && v.turned ? 1 : 0; s.disc.to = out && !v.turned && s.out.x > 0.62 ? 1 : 0; s.disc.freq = s.disc.to ? 1.7 : 3; if (out) s.wall.to = 0;
      s.slot.to = far > 0 ? far : Math.min(0, far + 1); s.lift.to = this.hover === s && !this.wallOn && i !== front ? 0.17 : 0;
      const want = clamp(-far), was = s.flip.x;
      if (held && !calm) { const d = clamp(want - was, -9 * dt, 9 * dt); s.flip.to = want; s.flip.x += d; s.flip.v = d / dt; if (d) moving = true; } else { s.flip.to = want; moving = s.flip.step(dt) || moving; }
      if (was > 0.05 && s.flip.x <= 0.05 && s.flip.v < -1) knock.v += Math.max(-9, s.flip.v) * 0.1; // it lands on the stack, and the stack gives
      // For people who want less motion: there at once, and only the light comes up.
      if (calm) { for (const p of s.springs) if (p.x !== p.to) { p.jump(p.to); if (p !== s.slot && p !== s.tab) s.light = 0; } } else for (const p of s.springs) if (p !== s.flip) moving = p.step(dt) || moving;
      if ((far < -12 || far > DEEP) && s.flip.still && s.wall.x < 0.01 && !this.wallOn && s.out.x < 0.01 && this.deck.length > DEEP + 13) { this.by[i] = null; this.free(s); continue; }
      moving = this.develop(s, dt, v) || moving; this.stand(s, v);
    }
    for (let k = this.falling.length - 1; k >= 0; k--) { const s = this.falling[k]; s.out.step(dt); s.disc.step(dt); s.turn.step(dt); s.wall.step(dt); s.lift.step(dt); if (calm || !s.fall(dt)) { this.falling.splice(k, 1); this.free(s); } else this.stand(s, v); moving = true; }
    for (let k = this.flights.length - 1; k >= 0; k--) { const f = this.flights[k]; f.t += dt / FLIGHT; moving = true; if (f.t >= 1) { this.flights.splice(k, 1); f.done(); } }
    this.write(v); return moving;
  }
  /** The pictures come up, and the light finds the sleeve. */
  private develop(s: Sleeve, dt: number, v: Scene): boolean {
    const was = s.shown + s.near + s.light; s.shown = s.look.cover.layer < 0 ? 0 : Math.min(1, s.shown + dt / 0.42); s.near = s.look.large.layer < 0 ? 0 : Math.min(1, s.near + dt / 0.2);
    const deep = 0.13 + 0.87 * Math.exp(-Math.max(0, s.slot.x) / 11), wall = clamp(s.wall.x), room = 1 - 0.87 * clamp(this.dim.x) * (1 - clamp(s.out.x)), hot = this.hover === s ? 0.35 : 0, edge = this.wallOn ? 1 - 0.55 * clamp((Math.abs(Math.floor(s.i / GRID.lanes) - this.scroll.x) * GRID.step) / (0.5 * (GRID.across ? v.w : v.h))) ** 2 : 1;
    const to = lerp(Math.min(1, lerp(deep, 1, clamp(s.lift.x * 6)) + hot * 0.4), edge * (1 + hot), wall) * room; s.light += (to - s.light) * (1 - Math.exp(-dt * 11)); if (Math.abs(to - s.light) < 0.002) s.light = to;
    return Math.abs(s.shown + s.near + s.light - was) > 1e-4;
  }
  /** Where it is, as a pose and as a matrix. */
  private stand(s: Sleeve, v: Scene): void {
    const o = s.at, u = s.slot.x, k = this.knock.x, first = clamp(1 - Math.abs(u)) * (1 - clamp(s.flip.x)), loose = 0.25 + 0.75 * Math.exp(-Math.abs(u) / 9);
    inCrate(o, u, s.flip.x + (k > 0 ? k * first * 0.4 : 0), s.up.x, s.lift.x, v.pack); const press = k < 0 ? k * Math.exp(-u / 3) : 0;
    o.a += s.da * 0.014 * (1 - first * 0.7) * loose + press * 0.1; o.y += s.dy * 0.009 * (1 - first) * loose; o.z += press * 0.03; o.x += s.dx * (1 - first * 0.6); o.c = s.dc * (1 - first * 0.5);
    if (s.wall.x > 0.001) { this.onWall(B, s.i, v); if (this.hover === s) { B.k *= 1.05; } const t = s.wall.x; blend(o, o, B, t); o.y += Math.sin(Math.PI * clamp(t)) * 0.25; }
    if (s.out.x > 0.001 || s.out.x < -0.001) { this.pulled(C, s, v); const t = s.out.x; blend(o, o, C, t); o.y += Math.sin(Math.PI * clamp(t)) * 0.14; o.r += Math.PI * s.turn.x; }
    matrix(s.m, o);
  }
  private write(v: Scene): void {
    let n = 0; const near = this.riffle.at + 1.5; // behind the front one nothing can be seen in the ground
    for (const f of this.flights) { this.fly(f, v); matrix(M, f.at); n = this.row(n, M, f.look, f.seed, 1, 1, 1.15, 0, null, 0, 0.4); }
    for (const s of this.by) if (s && s.out.x > 0.03) n = this.sleeve(n, s, 0);
    for (let pass = 0; pass < 2; pass++) {
      let before: Sleeve | null = null;
      for (let i = 0; i < this.by.length && n < MOST; i++) {
        const s = this.by[i]; if (!s || s.up.x <= 0.002) continue;
        const hid = s.flip.x > 0.9 && s.slot.x < -FAN - 0.9 && s.wall.x < 0.01, first = i < near;
        if (!hid && s.out.x <= 0.03 && first === (pass === 0) && (s.wall.x < 0.5 || this.seen(s, v))) n = this.sleeve(n, s, before ? cover(before, s) : 0);
        before = hid ? null : s;
      }
      if (!pass) this.near = n;
    }
    for (const s of this.falling) if (n < MOST) n = this.sleeve(n, s, 0);
    this.count = n;
  }
  private seen(s: Sleeve, v: Scene): boolean { const p = this.rig.onScreen(HIT, s.at.x, s.at.y, s.at.z), g = (GRID.step / (GRID.across ? v.w : v.h)) * 2.4; return GRID.across ? Math.abs(p[0]) < 1 + g : Math.abs(p[1]) < 1 + g; }
  private sleeve(n: number, s: Sleeve, covered: number): number { const g = s.out.x > 0 ? clamp(s.out.x) : 0; return this.row(n, s.m, s.look, s.seed, s.shown, s.near, Math.max(0, s.light), covered, s.mark, clamp(s.tab.x, 0, 1.2), Math.max(g, 0.35 * clamp(s.wall.x), 0.25 * clamp(1 - s.slot.x))); }
  private row(n: number, m: Float32Array, look: Look, seed: number, shown: number, near: number, light: number, covered: number, tab: Tab | null, tabUp: number, gloss: number): number {
    const d = this.data, o = n * STRIDE, t = look.tones?.[0] ?? look.paper; d.set(m, o);
    d[o + 12] = Math.max(0, look.cover.layer); d[o + 13] = shown; d[o + 14] = Math.max(0, look.large.layer); d[o + 15] = look.large.layer < 0 ? 0 : near;
    d[o + 16] = covered ? OVER[0] : 0; d[o + 17] = covered ? OVER[1] : 1; d[o + 18] = covered; d[o + 19] = light;
    d[o + 20] = lin(t >> 16 & 255); d[o + 21] = lin(t >> 8 & 255); d[o + 22] = lin(t & 255); d[o + 23] = seed * 0.999;
    d[o + 24] = look.back.layer; d[o + 25] = gloss; d[o + 26] = 0.2 + 0.72 * ((seed * 7) % 1) ** 1.6; d[o + 27] = tab ? tabUp : 0;
    d[o + 28] = tab ? tab.rgb[0] : 0; d[o + 29] = tab ? tab.rgb[1] : 0; d[o + 30] = tab ? tab.rgb[2] : 0; d[o + 31] = tab ? tab.x : 0; return n + 1;
  }

  // ---------- The pointer ----------
  /** Which sleeve is under a point of the screen, front ones first. Also says where on it, in `where`: -0.5 to 0.5. */
  pick(nx: number, ny: number, where?: Vec3): Sleeve | null {
    this.rig.ray(nx, ny, EYE, DIR); let best: Sleeve | null = null, near = Infinity;
    for (const s of this.by) {
      if (!s || s.up.x < 0.3 || (s.flip.x > 0.5 && s.slot.x < -FAN && s.wall.x < 0.5 && s.out.x < 0.5)) continue;
      const t = this.onBoard(s, HIT); if (t < near && Math.abs(HIT[0]) < 0.5 && Math.abs(HIT[1]) < 0.5) { near = t; best = s; if (where) where.set(HIT); }
    }
    return best;
  }
  /** Where the last ray meets the plane of a sleeve, in that sleeve's own measure. Returns how far away. */
  private onBoard(s: Sleeve, o: Vec3): number {
    const m = s.m, k = 1 / (s.at.k * s.at.k), zx = m[2], zy = m[6], zz = m[10], px = EYE[0] - m[3], py = EYE[1] - m[7], pz = EYE[2] - m[11], t = -(px * zx + py * zy + pz * zz) / (DIR[0] * zx + DIR[1] * zy + DIR[2] * zz || 1e-9);
    if (t < 0) return Infinity; const x = px + DIR[0] * t, y = py + DIR[1] * t, z = pz + DIR[2] * t; o[0] = (x * m[0] + y * m[4] + z * m[8]) * k; o[1] = (x * m[1] + y * m[5] + z * m[9]) * k; o[2] = 0; return t;
  }
  /** The same for one sleeve, also beside it: for the disc. */
  over(s: Sleeve, nx: number, ny: number, o: Vec3): boolean { this.rig.ray(nx, ny, EYE, DIR); return this.onBoard(s, o) < Infinity; }

  /** A copy of a sleeve takes off, to a place on the screen (CSS pixels). */
  launch(s: Sleeve, to: Spot, v: Scene, done: () => void): void {
    const { rig } = this, p = rig.onScreen(HIT, s.at.x, s.at.y, s.at.z), m = rig.view, far = -(m[2] * s.at.x + m[6] * s.at.y + m[10] * s.at.z + m[14]);
    this.flights.push({ look: s.look, seed: s.seed, t: 0, from: { ...s.at }, at: pose(), a: { x: ((p[0] + 1) / 2) * v.w, y: ((1 - p[1]) / 2) * v.h, size: (s.at.k * rig.proj[5] * v.h) / (2 * far) }, b: to, far, done });
  }
  /** Up, over, and down into the button: it lifts off softly and arrives with speed, so that the button has something to catch. */
  private fly({ t, a, b, from, far, at }: Flight, v: Scene): void {
    const e = t * t * (2 - t), q = 1 - e, cx = a.x + (b.x - a.x) * 0.22, cy = Math.min(a.y, b.y + (a.y - b.y) * 0.02), size = Math.exp(lerp(Math.log(a.size), Math.log(b.size), e ** 0.85)), d = lerp(far * 0.86, 1.7, Math.min(1, t * 2)), arc = Math.sin(Math.PI * t);
    this.facing(at, q * q * a.x + 2 * q * e * cx + e * e * b.x, q * q * a.y + 2 * q * e * cy + e * e * b.y, d, v);
    const own = 1 - Math.min(1, t * 3); at.a = lerp(at.a, from.a, own) - arc * 0.3; at.r = from.r + arc * 0.55; at.c = lerp(-0.55 * e, from.c, own); at.k = (2 * size * d) / (this.rig.proj[5] * v.h);
  }
}
const M = new Float32Array(12), OVER = new Float32Array(2);
const lin = (c: number): number => (c / 255) ** 2.2;

/** The top edge of the sleeve in front, as the one behind sees it: how high, and how far off. Returns how much it counts. */
function cover(a: Sleeve, b: Sleeve): number {
  const p = a.m, q = b.m, y = p[7] + p[5] * 0.5 - q[7], z = p[11] + p[9] * 0.5 - q[11];
  OVER[0] = (y * q[5] + z * q[9]) + 0.5; OVER[1] = y * q[6] + z * q[10]; return (1 - clamp(a.out.x * 1.6)) * (1 - clamp(Math.max(a.wall.x, b.wall.x) * 2)) * clamp(a.up.x) * (OVER[1] > 0 ? 1 : 0);
}
