import type { CountryId } from '@shared/types';
import type { Place, Shape, World } from './geometry';
import { css, heatColor, mix, topOf, type Palette, type Rgb } from './heat';
import { hitTest, type Pointer } from './hit';
import { clamp, flight, frame, home, maxK, minK, toScreen, toWorld, type Size, type View } from './view';

type Tally = Record<CountryId, number | null> | null;
type Colors = Map<CountryId, Rgb>;
/** One bitmap of the land. It is drawn larger than the window, then only moved by CSS transform until it no longer fits. */
type Sheet = { el: HTMLCanvasElement; ctx: CanvasRenderingContext2D; at: View | null; colors: Colors; blanks: Set<CountryId> };

const MARGIN = 0.22; // extra land drawn around the window, as a share of its size
const FADE = 900;
const ease = (t: number) => (t < 0.5 ? 4 * t * t * t : 1 - (-2 * t + 2) ** 3 / 2), easeOut = (t: number) => 1 - (1 - t) ** 3;

export class MapEngine {
  view: View = { x: 0, y: 0, k: 1 };
  size: Size = { w: 1, h: 1, top: 64 };
  selected: CountryId | null = null;
  hovered: CountryId | null = null;
  /** The hovered country came from the keyboard, so mark it like any other focus. */
  focused = false;
  covered = false;
  calm = false;
  /** Called on every frame in which the view moved. */
  onMove: () => void = () => {};
  /** Milliseconds each full land drawing took, newest last. Read by the performance check. */
  readonly cost: number[] = [];

  private dpr = 1;
  private paths = new Map<Shape, Path2D>();
  /** Outlines with fewer points, used for the selection while the map flies. */
  private rough = new Map<Shape, Path2D>();
  private borders = new Path2D();
  private front: Sheet; private back: Sheet;
  private raf = 0; private painted = 0; private moved = 0;
  private anim: ((now: number) => boolean) | null = null;
  private flying = false;
  private wheel: { k: number; px: number; py: number; last: number } | null = null;
  private counts: Tally = null; private waiting = false; private first = true;
  private fade: { from: number; old: Sheet } | null = null;

  constructor(private world: World, front: HTMLCanvasElement, back: HTMLCanvasElement, private top: HTMLCanvasElement, private palette: Palette) {
    const sheet = (el: HTMLCanvasElement): Sheet => ({ el, ctx: el.getContext('2d', { alpha: false })!, at: null, colors: new Map(), blanks: new Set() });
    this.front = sheet(front); this.back = sheet(back);
    for (const s of world.shapes) this.paths.set(s, trace(s.rings, new Path2D(), true));
    for (const b of world.borders) trace([b], this.borders, false);
    this.tint(this.front);
  }

  destroy() { cancelAnimationFrame(this.raf); this.raf = 0; this.anim = null; this.destroyed = true; }
  private destroyed = false;

  resize(w: number, h: number, top: number) {
    const before = this.size, was = this.view, fresh = before.w <= 1;
    this.size = { w, h, top }; this.dpr = Math.min(2, window.devicePixelRatio || 1);
    for (const s of [this.front, this.back]) {
      s.el.width = Math.round(w * (1 + 2 * MARGIN) * this.dpr); s.el.height = Math.round(h * (1 + 2 * MARGIN) * this.dpr);
      s.el.style.width = `${w * (1 + 2 * MARGIN)}px`; s.el.style.height = `${h * (1 + 2 * MARGIN)}px`; s.el.style.left = `${-w * MARGIN}px`; s.el.style.top = `${-h * MARGIN}px`;
      s.at = null;
    }
    this.top.width = Math.round(w * this.dpr); this.top.height = Math.round(h * this.dpr);
    this.view = fresh ? home(this.size, this.world) : clamp({ ...was, k: (was.k * w) / before.w }, this.size, this.world);
    if (this.selected && (this.covered || fresh)) { this.anim = null; this.flying = false; this.view = frame(this.selected, this.size, this.world, this.covered); }
    this.paint(this.front); this.wake();
  }

  // ---------- Color ----------
  setCounts(counts: Tally) {
    if (counts === this.counts) return;
    this.counts = counts; this.waiting = true;
    this.wake();
  }
  colorOf(id: CountryId): Rgb { return this.front.colors.get(id) ?? this.palette.blank; }
  private tint(s: Sheet): boolean {
    const max = topOf(this.counts ? Object.values(this.counts) : []);
    let changed = false;
    for (const p of this.world.places) {
      const n = this.counts?.[p.id] ?? null, c = heatColor(this.palette, n, max), was = this.front.colors.get(p.id);
      if (!was || Math.abs(was[0] - c[0]) + Math.abs(was[1] - c[1]) + Math.abs(was[2] - c[2]) > 1 || this.front.blanks.has(p.id) !== (n == null)) changed = true;
      s.colors.set(p.id, c);
      if (n == null) s.blanks.add(p.id); else s.blanks.delete(p.id);
    }
    return changed;
  }
  /** New counts are painted on the spare sheet, which then fades in over the old one. */
  private recolor(now: number) {
    if (!this.waiting || this.fade || this.covered || this.anim || this.wheel) return;
    this.waiting = false;
    const next = this.back;
    if (!this.tint(next)) return;
    next.at = null;
    const old = this.front;
    this.front = next; this.back = old;
    next.el.style.transition = 'none'; next.el.style.opacity = '0'; next.el.style.visibility = 'visible'; next.el.style.zIndex = '1'; old.el.style.zIndex = '0';
    this.paint(next); this.place(next);
    void next.el.offsetWidth;
    const ms = this.first ? 1400 : FADE; this.first = false;
    next.el.style.transition = `opacity ${ms}ms linear`; next.el.style.opacity = '1';
    this.fade = { from: now, old };
    setTimeout(() => {
      if (this.destroyed) return;
      this.fade = null; old.el.style.visibility = 'hidden'; this.wake();
    }, ms + 40);
  }

  // ---------- Drawing ----------
  private paint(s: Sheet) {
    const began = performance.now(), { ctx } = s, { w, h } = this.size, v = this.view, f = this.dpr * v.k, p = this.palette;
    const ox = (w / 2 + w * MARGIN) * this.dpr - v.x * f, oy = (h / 2 + h * MARGIN) * this.dpr - v.y * f;
    ctx.setTransform(1, 0, 0, 1, 0, 0);
    ctx.fillStyle = css(p.sea); ctx.fillRect(0, 0, s.el.width, s.el.height);
    ctx.setTransform(f, 0, 0, f, ox, oy);
    const halfW = (w * (0.5 + MARGIN)) / v.k, halfH = (h * (0.5 + MARGIN)) / v.k;
    const seen = this.world.shapes.filter((g) => g.name !== 'Antarctica' && g.box[2] > v.x - halfW && g.box[0] < v.x + halfW && g.box[3] > v.y - halfH && g.box[1] < v.y + halfH);
    ctx.lineJoin = 'round';
    for (const g of seen) {
      ctx.fillStyle = css(g.country ? s.colors.get(g.country)! : mix(p.sea, p.zero, 0.45));
      ctx.fill(this.paths.get(g)!, 'evenodd');
    }
    // Dark lines cut the counted land apart; countries still waiting for a number are hollow, with a thin outline.
    ctx.strokeStyle = css(p.sea); ctx.lineWidth = Math.min(1.1, 0.55 + v.k * 0.05) / v.k; ctx.stroke(this.borders);
    ctx.strokeStyle = css(mix(p.line, p.paper, 0.1)); ctx.lineWidth = 0.7 / v.k;
    for (const g of seen) if (g.country && s.blanks.has(g.country)) ctx.stroke(this.paths.get(g)!);
    s.at = { ...v };
    this.painted = performance.now(); this.cost.push(this.painted - began); if (this.cost.length > 200) this.cost.shift();
  }
  private place(s: Sheet) {
    if (!s.at) return;
    const { x, y, k } = this.view, z = k / s.at.k;
    s.el.style.transform = `translate3d(${(s.at.x - x) * k}px, ${(s.at.y - y) * k}px, 0) scale(${z})`;
  }
  private fits(s: Sheet): boolean {
    if (!s.at) return false;
    const { w, h } = this.size, { x, y, k } = this.view, z = k / s.at.k;
    const roomX = w * (0.5 + MARGIN) * z - Math.abs(s.at.x - x) * k, roomY = h * (0.5 + MARGIN) * z - Math.abs(s.at.y - y) * k;
    return roomX >= w / 2 && roomY >= h / 2 && z < 2.4;
  }

  /** Dots, hover and selection: small, so drawn fresh every frame at full sharpness. */
  private overlay() {
    const ctx = this.top.getContext('2d')!, { w, h } = this.size, v = this.view, p = this.palette;
    ctx.setTransform(this.dpr, 0, 0, this.dpr, 0, 0); ctx.clearRect(0, 0, w, h);
    const old = this.fade?.old, t = this.fade ? Math.min(1, (performance.now() - this.fade.from) / FADE) : 1;
    const small = v.k < 1.2 ? 2.6 : 3.4;
    const dot = (q: Place, r: number, fill: Rgb, ring: string, width: number) => {
      const [x, y] = toScreen(v, this.size, q.at);
      if (x < -20 || y < -20 || x > w + 20 || y > h + 20) return;
      ctx.beginPath(); ctx.arc(x, y, r + 1.6, 0, 7); ctx.fillStyle = css(p.sea, 0.75); ctx.fill();
      ctx.beginPath(); ctx.arc(x, y, r, 0, 7); ctx.fillStyle = css(fill); ctx.fill();
      ctx.strokeStyle = ring; ctx.lineWidth = width; ctx.stroke();
    };
    for (const q of this.world.places) {
      if (!q.dot || q.id === this.selected || q.id === this.hovered) continue;
      const fadeOut = q.shapes.length ? Math.min(1, Math.max(0, (26 - q.span * v.k) / 12)) : 1;
      if (!fadeOut) continue;
      ctx.globalAlpha = fadeOut * (this.covered ? 0.4 : 1);
      const now = this.colorOf(q.id), c = old ? mix(old.colors.get(q.id) ?? now, now, t) : now;
      dot(q, small, c, css(mix(c, p.paper, 0.42)), 1);
    }
    ctx.globalAlpha = 1;
    const outline = (id: CountryId, color: string, width: number, fill: boolean) => {
      const q = this.world.byId.get(id)!;
      ctx.save();
      ctx.translate(w / 2 - v.x * v.k, h / 2 - v.y * v.k); ctx.scale(v.k, v.k); ctx.lineJoin = 'round';
      for (const g of q.shapes) {
        const path = this.anim || this.wheel ? this.coarse(g) : this.paths.get(g)!;
        if (fill) { ctx.fillStyle = css(this.colorOf(id)); ctx.fill(path, 'evenodd'); }
        ctx.strokeStyle = color; ctx.lineWidth = width / v.k; ctx.stroke(path);
      }
      ctx.restore();
      if (q.dot && q.span * v.k < 26) {
        dot(q, small + 1.4, this.colorOf(id), color, width);
        // A second ring, so one speck in an ocean is still easy to find.
        if (fill) { const [x, y] = toScreen(v, this.size, q.at); ctx.beginPath(); ctx.arc(x, y, small + 9, 0, 7); ctx.strokeStyle = color; ctx.globalAlpha = 0.45; ctx.lineWidth = 1.2; ctx.stroke(); ctx.globalAlpha = 1; }
      }
    };
    if (this.hovered && this.hovered !== this.selected && !this.covered) outline(this.hovered, this.focused ? css(p.hot) : css(p.paper, 0.75), this.focused ? 2 : 1.2, this.focused);
    if (this.selected) outline(this.selected, css(p.paper), this.covered ? 1.6 : 1.8, this.covered);
  }

  private coarse(g: Shape): Path2D {
    let path = this.rough.get(g);
    if (!path) this.rough.set(g, (path = trace(g.rings.map(thin).filter((r) => r.length > 6), new Path2D(), true)));
    return path;
  }

  // ---------- Frame loop: runs only while something moves ----------
  wake = () => { if (!this.raf && !this.destroyed) this.raf = requestAnimationFrame(this.tick); };
  private tick = (now: number) => {
    this.raf = 0;
    let busy = false;
    if (this.anim) { if (this.anim(now)) busy = true; else { this.anim = null; this.flying = false; } this.moved = now; }
    if (this.wheel) {
      const g = this.wheel, dt = Math.min(50, now - g.last), k = this.calm ? g.k : this.view.k * (g.k / this.view.k) ** (1 - Math.exp(-dt / 55));
      g.last = now; this.zoomAround(Math.abs(g.k / k - 1) < 0.002 ? g.k : k, g.px, g.py); this.moved = now;
      if (this.view.k === g.k || Math.abs(g.k / this.view.k - 1) < 0.002) this.wheel = null; else busy = true;
    }
    this.recolor(now);
    const live = this.fade ? [this.front, this.fade.old] : [this.front];
    const settled = now - this.moved > 110 && !busy;
    for (const s of live) {
      if (!this.fits(s) || (settled && s.at && (s.at.k !== this.view.k || s.at.x !== this.view.x || s.at.y !== this.view.y))) this.paint(s);
      this.place(s);
    }
    this.overlay(); this.onMove();
    const stale = this.front.at!.k !== this.view.k || this.front.at!.x !== this.view.x || this.front.at!.y !== this.view.y;
    if (busy || stale || this.fade || (this.waiting && !this.covered)) this.wake();
  };

  // ---------- Moving ----------
  private zoomAround(k: number, px: number, py: number) {
    const [wx, wy] = toWorld(this.view, this.size, px, py), kk = Math.min(maxK(this.size), Math.max(minK(this.size), k));
    this.view = clamp({ k: kk, x: wx - (px - this.size.w / 2) / kk, y: wy - (py - this.size.h / 2) / kk }, this.size, this.world);
  }
  /** Stops any flight or glide where it is. */
  hold() { this.anim = null; this.flying = false; this.wheel = null; }
  drag(dx: number, dy: number) {
    this.hold();
    this.view = clamp({ ...this.view, x: this.view.x - dx / this.view.k, y: this.view.y - dy / this.view.k }, this.size, this.world);
    this.moved = performance.now(); this.wake();
  }
  /** Lets go of a drag at some speed (px/ms) and slows down. */
  glide(vx: number, vy: number) {
    if (this.calm || Math.hypot(vx, vy) < 0.15) return;
    let last = performance.now();
    this.anim = (now) => {
      const dt = Math.min(40, Math.max(0, now - last)); last = now;
      this.view = clamp({ ...this.view, x: this.view.x - (vx * dt) / this.view.k, y: this.view.y - (vy * dt) / this.view.k }, this.size, this.world);
      const f = Math.exp(-dt / 190); vx *= f; vy *= f;
      return Math.hypot(vx, vy) > 0.02;
    };
    this.wake();
  }
  pinch(factor: number, px: number, py: number) { this.hold(); this.zoomAround(this.view.k * factor, px, py); this.moved = performance.now(); this.wake(); }
  wheelBy(factor: number, px: number, py: number) {
    this.anim = null; this.flying = false;
    const from = this.wheel?.k ?? this.view.k;
    this.wheel = { k: Math.min(maxK(this.size), Math.max(minK(this.size), from * factor)), px, py, last: this.wheel?.last ?? performance.now() };
    this.wake();
  }
  zoomBy(factor: number) { this.flyTo(clamp({ ...this.view, k: this.view.k * factor }, this.size, this.world), 260); }
  goHome() { this.flyTo(home(this.size, this.world)); }
  flyTo(to: View, ms?: number) {
    const again = this.flying; this.hold();
    const from = this.view;
    if (this.calm) { this.view = to; this.moved = 0; this.wake(); return; }
    const f = flight(from, to, this.size);
    if (f.length < 1e-4) { this.wake(); return; }
    const time = ms ?? Math.min(1700, Math.max(480, f.length * 520)), start = performance.now(), curve = again || ms ? easeOut : ease; // a redirected flight keeps its pace
    this.flying = true;
    this.anim = (now) => { const t = Math.min(1, Math.max(0, (now - start) / time)); this.view = t === 1 ? to : f.at(curve(t)); return t < 1; };
    this.wake();
  }
  show(id: CountryId | null, covered: boolean) {
    const uncovered = this.covered && !covered;
    this.selected = id; this.covered = covered;
    if (id && (covered || uncovered)) this.flyTo(frame(id, this.size, this.world, covered)); else this.wake();
  }
  /** Moves just enough that a country picked with the keyboard is comfortably in view. */
  reveal(id: CountryId) {
    const p = this.world.byId.get(id)!, [x, y] = toScreen(this.view, this.size, p.at), { w, h, top } = this.size, tight = p.span * this.view.k < 16;
    if (x > w * 0.12 && x < w * 0.88 && y > top + h * 0.08 && y < h * 0.85 && !tight) return this.wake();
    this.flyTo(clamp({ x: p.at[0], y: p.at[1], k: tight ? Math.max(this.view.k, Math.min(maxK(this.size), 4 * Math.max(1, this.size.w / 1000))) : this.view.k }, this.size, this.world));
  }
  setHover(id: CountryId | null, focused = false) { if (id !== this.hovered || focused !== this.focused) { this.hovered = id; this.focused = focused; this.wake(); } }
  pick(px: number, py: number, pointer: Pointer): CountryId | null { return hitTest(this.world, this.view, this.size, px, py, pointer); }
  anchor(id: CountryId): [number, number] { return toScreen(this.view, this.size, this.world.byId.get(id)!.at); }
}

function thin(r: Float32Array): Float32Array {
  const out = [r[0], r[1]];
  for (let i = 2; i < r.length; i += 2) if (Math.abs(r[i] - out[out.length - 2]) + Math.abs(r[i + 1] - out[out.length - 1]) > 0.35) out.push(r[i], r[i + 1]);
  return Float32Array.from(out);
}
function trace(rings: Float32Array[], path: Path2D, close: boolean): Path2D {
  for (const r of rings) {
    path.moveTo(r[0], r[1]);
    for (let i = 2; i < r.length; i += 2) path.lineTo(r[i], r[i + 1]);
    if (close) path.closePath();
  }
  return path;
}
