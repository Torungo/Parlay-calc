/** The crate: what the store says, turned into sleeves that move; what the hand does, turned into words for the store. */
import type { Rec } from '@shared/types';
import { isWide, phone } from '../core/director';
import { clamp, TAU, vec3 } from '../core/math';
import { rgbOf } from '../core/mood';
import { LANDED } from '../core/rig';
import type { Layer, Stage, Touch } from '../core/stage';
import { dock, events, go, type State, useStore } from '../core/store';
import * as records from '../records';
import { Bin, OUT, type Scene, type Sleeve, type Tab } from './bin';
import { type Disc, Paint } from './paint';
import { Pictures } from './pictures';
import { gapsOf } from './place';
import { Wheel } from './riffle';

/** Turns per minute as radians per second, and the slow turn of a disc that nobody plays. */
const rpm = (n: number): number => (n / 60) * TAU, IDLE = 0.5;
const AT = vec3();

export const createCrate = (stage: Stage): Layer => new Crate(stage);

class Crate implements Layer {
  private pictures: Pictures; private bin: Bin; private paint: Paint; private wheel = new Wheel();
  private seen: State | null = null; private place = ''; private there = false; private dist = Infinity;
  private scene: Scene = { pulled: false, turned: false, walled: false, w: 1, h: 1, wide: true, pack: 1, px: 0, py: 0 };
  /** What is in my crates: record to the crate it is in. */
  private tabs = new Map<number, Tab>();
  private discs: Disc[] = []; private spin = 0;
  private grab: { what: 'sleeves' | 'disc' | 'pulled' | 'wall' | 'none'; along: 'x' | 'y' | null; angle: number; turned: number } = { what: 'none', along: null, angle: 0, turned: 0 };
  private rest = 0; private asked = new Float64Array(6); private aimed: unknown = 0; private aimWait = 0;

  constructor(private stage: Stage) {
    this.pictures = new Pictures(stage.gl, () => stage.wake()); this.bin = new Bin(this.pictures, stage.rig, stage.calm, (r) => this.tabs.get(r.id) ?? null); this.paint = new Paint(stage, this.pictures);
    // When the graphics card forgets everything, all of this is built again. The old one must not go on listening.
    const off = [useStore.subscribe(() => stage.wake()), events.on('keep', ({ index }) => { if (this.gone(off)) return; this.fly(index); }), events.on('bump', ({ dir }) => { if (this.gone(off) || stage.calm) return; this.bin.knock.v += dir > 0 ? 5.5 : -5; stage.wake(); })];
  }
  private gone(off: (() => void)[]): boolean { const lost = this.stage.gl.isContextLost(); if (lost) { off.forEach((f) => f()); this.pictures.close(); } return lost; }

  // ---------- What the store says ----------
  private see(s: State): void {
    const was = this.seen, { bin } = this, place = s.view === 'planet' ? '' : s.mine ?? s.country ?? ''; this.seen = s;
    if (!was || s.kept !== was.kept || s.crates !== was.crates || s.mine !== was.mine) this.sort(s);
    if (place !== this.place) { this.place = place; this.there = false; this.dist = Infinity; this.aimed = 0; bin.drop(); bin.raised = false; }
    // A new crate, or the next records from the same search: old ones out, new ones in. My own crate, or records tucked in behind the front one: only what is different moves.
    if (this.there && s.dealt && s.deck !== bin.deck) { const same = this.dealt.place === place && (this.dealt.id === s.deckId || s.mine !== null); this.dealt = { place, id: s.deckId }; if (same) bin.change(s.deck, s.front); else bin.deal(s.deck, s.front); }
    else if (this.there && s.front !== bin.riffle.front && !(bin.riffle.leads && was?.front !== s.front && this.mine === s.front)) bin.riffle.to(s.front);
    const v = this.scene; v.pulled = s.view === 'record'; v.turned = s.turned; if (v.walled !== s.wall) { v.walled = s.wall; bin.hang(s.wall, v); }
    else if (s.wall && was && s.front !== was.front) bin.show(s.front, v);
  }
  private mine = -1; // the front I set myself
  private dealt = { place: '', id: -1 }; // the deck that stands in the crate
  private lead(): void { const f = this.bin.riffle.front; if (this.bin.riffle.leads && f !== useStore.getState().front) { this.mine = f; go.front(f); } }
  private sort(s: State): void {
    this.tabs.clear(); const of = new Map(s.crates.map((c, i) => [c.id, { x: -0.36 + (i % 6) * 0.145, rgb: rgbOf(parseInt(c.color.slice(1), 16)).map((v) => (v / 255) ** 2.2) as unknown as Tab['rgb'] }]));
    for (const k of s.kept) { const t = of.get(k.crateId); if (t && (!s.mine || k.crateId === s.mine)) this.tabs.set(k.rec.id, t); }
    this.bin.retab();
  }
  private size(): void { const { width, height } = this.stage, v = this.scene; v.w = width; v.h = height; v.wide = isWide(width, height); v.pack = v.wide ? 1 : phone(width, height).pack; }
  /** The camera is nearly there, so the crate can come up. */
  private landing(): boolean { const { rig } = this.stage, d = rig.now.dist, closer = d < this.dist; this.dist = d; return rig.landed > 0.6 && (!rig.flying || (closer && d < LANDED.dist * 2.1)); }

  // ---------- Every frame ----------
  resize(): void { this.size(); }
  update(dt: number): boolean {
    const { bin, stage, pictures, scene } = this, s = useStore.getState(); scene.px = stage.pointer.x; scene.py = stage.pointer.y;
    if (this.place && !this.there && this.landing() && s.dealt) { this.there = true; bin.raised = true; this.dealt.place = ''; if (!s.deck.length) bin.change(s.deck, 0); }
    if (s !== this.seen || (this.there && s.dealt && s.deck !== bin.deck)) this.see(s);
    if (!this.place && !bin.count && bin.box.still && !bin.flights.length) return pictures.step();
    this.wheel.step(dt); let moving = bin.update(dt, this.scene); this.lead();
    moving = this.turnDiscs(dt) || moving; moving = this.light(dt) || moving;
    this.rest = bin.riffle.front === this.last ? this.rest + dt : 0; this.last = bin.riffle.front; this.wishes();
    this.paint.ready(bin); return pictures.step() || moving || (this.rest < 0.2 && bin.deck.length > 0); // a little longer, to ask for the large picture once I have stopped
  }
  private last = -1;
  /** The light of the room follows the cover in front. Not at every single one while I riffle. */
  private light(dt: number): boolean {
    if (!this.place || !this.there) return false; const f = this.bin.front, tones = f ? f.look.tones : null, key = f ? tones ?? f : null; this.aimWait -= dt;
    if (key === this.aimed && this.aimedPulled === this.scene.pulled) return false; if (this.aimWait > 0) return true;
    this.aimed = key; this.aimedPulled = this.scene.pulled; this.aimWait = 0.07; if (tones || !f) this.stage.mood.aim(tones, this.scene.pulled ? 0.5 : 0.8); return true;
  }
  private aimedPulled = false;
  /** Tells the pictures what is needed next, when that has changed. */
  private wishes(): void {
    const { bin, pictures, scene: v } = this, at = bin.riffle.front, calm = this.rest > 0.1, wall = v.walled ? Math.round(bin.scroll.x) : -1, q = this.asked, id = this.seen?.deckId ?? 0; if (q[0] === id && q[1] === bin.deck.length && q[2] === at && q[3] === +calm && q[4] === +v.pulled && q[5] === wall) return;
    q[0] = id; q[1] = bin.deck.length; q[2] = at; q[3] = +calm; q[4] = +v.pulled; q[5] = wall;
    pictures.begin(); const want = (i: number): void => { const r = bin.deck[i]; if (r) pictures.want(pictures.of(r).cover); };
    if (v.walled) { const g = bin.grid(v), half = Math.ceil((g.across ? v.w : v.h) / g.step / 2) + 1; for (let k = 0; k <= half; k++) for (const c of k ? [wall + k, wall - k] : [wall]) for (let l = 0; l < g.lanes; l++) want(c * g.lanes + l); }
    else {
      want(at); const f = bin.deck[at], look = f && pictures.of(f);
      if (look && (calm || v.pulled)) { pictures.want(look.large); if (v.pulled) { pictures.want(look.label); this.tracks(f); if (look.tracks !== undefined) pictures.want(look.back); } }
      want(at + 1); want(at - 1); if (calm) for (const i of [at + 1, at - 1]) { const r = bin.deck[i]; if (r) { pictures.want(pictures.of(r).large); if (v.pulled) pictures.want(pictures.of(r).label); } }
      for (let k = 2; k < 46; k++) { want(at + k); if (k < 6) want(at - k); }
    }
    pictures.end();
  }
  private tracks(r: Rec): void { const look = this.pictures.of(r); if (look.tracks !== undefined || look.asking) return; look.asking = true; records.tracksOf(r).catch(() => null).then((t) => { look.tracks = t; look.asking = false; this.asked[0] = -1; this.stage.wake(); }); }

  // ---------- The disc ----------
  private turnDiscs(dt: number): boolean {
    const { bin, discs, seen, stage } = this; let moving = false; const front = this.scene.pulled ? bin.front : null;
    let known = !front; for (const d of discs) if (d.of === front) known = true; if (front && !known) { discs.push(this.disc(front)); this.spin = 0; }
    for (let i = discs.length - 1; i >= 0; i--) {
      const d = discs[i], s = d.of; if (s !== front && s.disc.still && s.disc.x < 0.004) { discs.splice(i, 1); continue; }
      if (s !== front) continue;
      if (d.from !== s.look.tracks) { d.from = s.look.tracks; d.gaps = gapsOf(d.from, d.label + 0.09, d.single); }
      const plays = seen?.playing?.id === s.rec.id, want = -(plays ? rpm(d.single ? 45 : 33.333) : stage.calm ? 0 : IDLE);
      if (this.grab.what === 'disc') { d.angle += this.grab.turned; const v = this.grab.turned / Math.max(dt, 1e-3); this.spin += (v - this.spin) * Math.min(1, dt * 22); this.grab.turned = 0; moving = true; }
      else { this.spin += (want - this.spin) * (1 - Math.exp(-dt / 0.42)); d.angle += this.spin * dt; if (Math.abs(this.spin) > 1e-3 && s.disc.x > 0.01) moving = true; }
    }
    return moving;
  }
  private disc(s: Sleeve): Disc {
    const single = s.rec.kind === '7"', label = single ? 0.5 : 0.333, t = s.look.tones?.[0] ?? s.look.paper;
    return { of: s, angle: 0, single, label, hole: single ? 0.055 : 0.024, gaps: gapsOf(null, label + 0.09, single), from: null, tone: rgbOf(t).map((v) => (v / 255) ** 2.2) as unknown as Disc['tone'] };
  }
  /** Where a point of the screen is on the disc: its distance from the middle, 1 at the rim, and the angle. */
  private onDisc(s: Sleeve, e: Touch): { r: number; a: number } | null { if (!this.bin.over(s, e.nx, e.ny, AT)) return null; const x = AT[0] - s.disc.x * OUT, y = AT[1]; return { r: Math.hypot(x, y) / 0.479, a: Math.atan2(y, x) }; }

  // ---------- Saving ----------
  private fly(index: number): void {
    const { bin, stage } = this, s = bin.by[index], rec = s?.rec, done = () => { if (rec) events.emit('docked', { rec }); }; stage.wake(); if (!s) return;
    const r = dock.el?.getBoundingClientRect(); if (!r || stage.calm) { done(); return; }
    bin.launch(s, { x: r.left + r.width / 2, y: r.top + r.height / 2, size: Math.min(r.height * 0.8, 30) }, this.scene, done);
  }

  // ---------- The hand ----------
  touch(e: Touch): void {
    const { bin, scene: v, stage, grab } = this, s = useStore.getState(); if (!this.there) return;
    if (v.pulled) { this.touchPulled(e); return; }
    if (v.walled) { this.touchWall(e); return; }
    const per = v.wide ? 120 : 92; // pixels for one sleeve
    if (e.type === 'move') { const hit = bin.riffle.held ? null : bin.pick(e.nx, e.ny); bin.hover = hit; stage.cursor(hit ? 'pointer' : 'default'); }
    else if (e.type === 'leave') { bin.hover = null; }
    else if (e.type === 'down') { grab.what = 'sleeves'; grab.along = null; bin.hover = null; }
    else if (e.type === 'drag') { grab.along ??= Math.abs(e.dx) > Math.abs(e.dy) ? 'x' : 'y'; bin.riffle.push((grab.along === 'x' ? -e.dx : e.dy) / per); stage.cursor('grabbing'); this.lead(); }
    else if (e.type === 'up') { bin.riffle.release((grab.along === 'x' ? -e.vx : e.vy) / per); grab.what = 'none'; stage.cursor('default'); this.lead(); }
    else if (e.type === 'tap') { const hit = bin.pick(e.nx, e.ny); if (hit) { if (hit.i === s.front) go.pull(); else go.front(hit.i); } }
    else if (e.type === 'wheel') { const { clicks, part } = this.wheel.read(Math.abs(e.dy) >= Math.abs(e.dx) ? e.dy : e.dx); bin.hover = null; if (clicks) this.step(clicks); else { bin.riffle.push(part, 'pad'); this.lead(); } }
  }
  private step(n: number): void { const { front, deck } = useStore.getState(), to = clamp(front + n, 0, deck.length - 1); if (to === front) go.flip(n > 0 ? 1 : -1); else go.front(to); }
  private touchPulled(e: Touch): void {
    const { bin, stage, grab } = this, s = bin.front; if (!s) return; const d = s.disc.x > 0.3 ? this.onDisc(s, e) : null, on = bin.over(s, e.nx, e.ny, AT) && Math.abs(AT[0]) < 0.5 && Math.abs(AT[1]) < 0.5, disc = !on && !!d && d.r < 1;
    if (e.type === 'move') stage.cursor(disc ? 'grab' : on ? 'pointer' : 'default');
    else if (e.type === 'down') { grab.what = disc ? 'disc' : 'pulled'; grab.along = null; grab.turned = 0; if (d) grab.angle = d.a; if (disc) stage.cursor('grabbing'); }
    else if (e.type === 'drag') {
      if (grab.what === 'disc') { if (d) { const by = ((d.a - grab.angle + Math.PI * 3) % TAU) - Math.PI; grab.angle = d.a; grab.turned += by; } return; }
      grab.along ??= Math.abs(e.dx) > Math.abs(e.dy) ? 'x' : 'y'; if (grab.along === 'x') { bin.swipe.x += e.dx; bin.swipe.to = bin.swipe.x; bin.swipe.v = e.vx; }
    } else if (e.type === 'up') {
      if (grab.what === 'pulled' && grab.along === 'x') { const x = bin.swipe.x + e.vx * 0.12; if (Math.abs(x) > 70) go.flip(x < 0 ? 1 : -1); } if (grab.what === 'pulled' && grab.along === 'y' && e.vy > 400) go.putBack();
      bin.swipe.to = 0; if (grab.what === 'disc') stage.cursor('grab'); grab.what = 'none';
    } else if (e.type === 'tap') { if (disc) return; if (on) go.turn(); else go.putBack(); }
    else if (e.type === 'wheel') { const { clicks } = this.wheel.read(e.dy || e.dx); if (clicks) go.flip(clicks > 0 ? 1 : -1); }
  }
  private touchWall(e: Touch): void {
    const { bin, stage, scene: v } = this, g = bin.grid(v), [lo, hi] = bin.ends(v), w = bin.scroll, by = (g.across ? -e.dx : -e.dy) / g.step;
    if (e.type === 'move') { const hit = bin.pick(e.nx, e.ny); bin.hover = hit; stage.cursor(hit ? 'pointer' : 'default'); } else if (e.type === 'leave') bin.hover = null;
    else if (e.type === 'drag') { bin.hover = null; w.freq = 9; w.to = w.x = clamp(w.x + by, lo - 0.6, hi + 0.6); w.v = 0; stage.cursor('grabbing'); }
    else if (e.type === 'up') { const vel = (g.across ? -e.vx : -e.vy) / g.step; w.freq = 0.55; w.v = vel; w.to = clamp(w.x + vel * 0.29, lo, hi); stage.cursor('default'); }
    else if (e.type === 'wheel') { w.freq = 1.7; w.to = clamp(w.to + (Math.abs(e.dy) > Math.abs(e.dx) ? e.dy : e.dx) / g.step * 1.1, lo, hi); }
    else if (e.type === 'tap') { const hit = bin.pick(e.nx, e.ny); if (hit) go.pull(hit.i); }
  }

  // ---------- Drawing ----------
  under(): void { if (this.bin.count || this.bin.box.x > 0.01) this.paint.under(this.bin); }
  draw(): void { if (this.bin.count || this.bin.box.x > 0.01) this.paint.draw(this.bin, this.discs); }
}
