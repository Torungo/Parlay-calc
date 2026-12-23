import type { CountryId } from '@shared/types';
import type { Place, Shape, World } from './geometry';
import { css, heatColor, mix, topOf, type Palette, type Rgb } from './heat';
import { hitTest, type Pointer } from './hit';
import { trace, type Painted, type Tally } from './painter';
import { clamp, flight, frame, home, maxK, minK, toScreen, toWorld, type Size, type View } from './view';
import type { Atlas } from './world';

/** A picture of the land on the page. It reaches past the window, so it can be moved by CSS transform until the next picture is ready. */
type Sheet = { el: HTMLCanvasElement; ctx: ImageBitmapRenderingContext; at: View | null; w: number; h: number; counts: Tally };

const MARGIN = 0.2; // extra land around what can be seen, as a share of it
const STRIP = 0.24; // how much of the window the map still shows above an open crate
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
  /** The first picture is up. */
  onReady: () => void = () => {};
  /** Milliseconds each picture took in the worker, newest last. Read by the performance check. */
  readonly cost: number[] = [];

  private world: World;
  private dpr = 1;
  private paths = new Map<Shape, Path2D>();
  /** Outlines with fewer points, used for the selection while the map flies. */
  private rough = new Map<Shape, Path2D>();
  private front: Sheet; private back: Sheet;
  /** The whole world, always there underneath: what shows at the edges when I move faster than pictures arrive. */
  private base: Sheet;
  private raf = 0; private moved = 0;
  private anim: ((now: number) => boolean) | null = null;
  private flying = false;
  private wheel: { k: number; px: number; py: number; last: number } | null = null;
  private counts: Tally = null; private first = true;
  private colors = new Map<CountryId, Rgb>();
  private fade: { from: number; ms: number; old: Sheet; colors: Map<CountryId, Rgb> } | null = null;
  private painting = false; private baseFor: Tally | undefined = undefined;
  private destroyed = false;

  constructor(private atlas: Atlas, [front, back, base]: HTMLCanvasElement[], private top: HTMLCanvasElement, private palette: Palette) {
    this.world = atlas.world;
    const sheet = (el: HTMLCanvasElement): Sheet => ({ el, ctx: el.getContext('bitmaprenderer')!, at: null, w: 0, h: 0, counts: null });
    this.front = sheet(front); this.back = sheet(back); this.base = sheet(base);
    this.colors = this.tint(null);
  }

  destroy() { cancelAnimationFrame(this.raf); this.raf = 0; this.anim = null; this.destroyed = true; }

  resize(w: number, h: number, top: number) {
    const before = this.size, was = this.view, fresh = before.w <= 1;
    this.size = { w, h, top }; this.dpr = Math.min(2, window.devicePixelRatio || 1);
    this.top.width = Math.round(w * this.dpr); this.top.height = Math.round(h * this.dpr);
    this.view = fresh ? home(this.size, this.world) : clamp({ ...was, k: (was.k * w) / before.w }, this.size, this.world);
    if (this.selected && (this.covered || fresh)) { this.anim = null; this.flying = false; this.view = frame(this.selected, this.size, this.world, this.covered); }
    this.baseFor = undefined;
    this.wake();
  }

  // ---------- Color ----------
  setCounts(counts: Tally) { if (counts !== this.counts) { this.counts = counts; this.wake(); } }
  colorOf(id: CountryId): Rgb { return this.colors.get(id) ?? this.palette.blank; }
  private tint(counts: Tally): Map<CountryId, Rgb> {
    const max = topOf(counts ? Object.values(counts) : []);
    return new Map(this.world.places.map((p) => [p.id, heatColor(this.palette, counts?.[p.id] ?? null, max)]));
  }
  private recolors(counts: Tally): boolean {
    const now = this.front.counts, next = this.tint(counts);
    return this.world.places.some(({ id }) => { const a = this.colorOf(id), b = next.get(id)!; return (now?.[id] == null) !== (counts?.[id] == null) || Math.abs(a[0] - b[0]) + Math.abs(a[1] - b[1]) + Math.abs(a[2] - b[2]) > 1; });
  }

  // ---------- Pictures of the land ----------
  /** What a new picture should show: everything visible, and a margin around it. */
  private wanted() {
    const { w, h } = this.size, v = this.view, seen = this.covered ? h * STRIP : h;
    return { view: { x: v.x, y: v.y + (seen - h) / 2 / v.k, k: v.k }, w: Math.ceil(w * (1 + 2 * MARGIN)), h: Math.ceil(seen * (1 + 2 * MARGIN)) };
  }
  /** How much of the margin is left on the tightest side: 1 untouched, 0 used up, below that the edge shows. */
  private spare(s: Sheet): number {
    if (!s.at) return -1;
    const { w, h } = this.size, v = this.view, seen = this.covered ? h * STRIP : h, z = v.k / s.at.k, x = (s.at.x - v.x) * v.k, y = (s.at.y - v.y) * v.k + (h - seen) / 2;
    return Math.min(((s.w * z - w) / 2 - Math.abs(x)) / (w * MARGIN), ((s.h * z - seen) / 2 - Math.abs(y)) / (seen * MARGIN));
  }
  /** One picture at a time. Whatever changed while it was drawn goes into the next. */
  private repaint(now: number, busy: boolean): void {
    if (this.painting || this.size.w <= 1) return;
    const { front, counts } = this, want = this.wanted(), at = front.at;
    const recolor = counts !== front.counts && !this.fade && !this.covered && !this.anim && !this.wheel && at !== null;
    if (recolor && !this.recolors(counts)) { front.counts = counts; return this.repaint(now, busy); }
    const same = at !== null && at.x === want.view.x && at.y === want.view.y && at.k === want.view.k && front.w === want.w && front.h === want.h, z = at ? want.view.k / at.k : 1;
    const settled = !busy && now - this.moved > 90;
    if (!at || recolor || (!same && (settled || this.spare(front) < 0.45 || z > 1.6 || z < 0.72))) {
      const use = recolor || !at ? counts : front.counts;
      this.ask(want, this.dpr, use, (p) => this.present(p, want, use));
    } else if (settled && !this.fade && this.baseFor !== front.counts) {
      const { w, h } = this.size, view = home(this.size, this.world), use = front.counts;
      this.ask({ view, w, h }, 1, use, (p) => { this.fill(this.base, p, { view, w, h }, use); this.baseFor = use; });
    }
  }
  private ask(area: { view: View; w: number; h: number }, dpr: number, counts: Tally, done: (p: Painted) => void) {
    this.painting = true;
    void this.atlas.draw({ ...area, dpr, counts }).then((p) => {
      this.painting = false;
      if (this.destroyed) { p.bitmap.close(); return; }
      this.cost.push(p.ms); if (this.cost.length > 200) this.cost.shift();
      done(p); this.wake();
    });
  }
  private fill(s: Sheet, { bitmap }: Painted, { view, w, h }: { view: View; w: number; h: number }, counts: Tally) {
    if (s.el.width !== bitmap.width || s.el.height !== bitmap.height) { s.el.width = bitmap.width; s.el.height = bitmap.height; }
    if (s.w !== w || s.h !== h) { s.el.style.width = `${w}px`; s.el.style.height = `${h}px`; s.el.style.margin = `${-h / 2}px 0 0 ${-w / 2}px`; }
    s.ctx.transferFromImageBitmap(bitmap);
    s.at = view; s.w = w; s.h = h; s.counts = counts;
    this.place(s);
  }
  private present(p: Painted, area: { view: View; w: number; h: number }, counts: Tally) {
    const old = this.front, started = old.at !== null;
    if (!started || counts === old.counts) {
      this.colors = this.tint(counts); this.fill(old, p, area, counts);
      if (!started) this.onReady();
      return;
    }
    // New counts: a new picture fades in over the old one.
    const next = this.back, ms = this.first ? 1400 : FADE;
    this.front = next; this.back = old; this.first = false;
    next.el.style.transition = 'none'; next.el.style.opacity = '0'; next.el.style.visibility = 'visible'; next.el.style.zIndex = '1'; old.el.style.zIndex = '0';
    this.fill(next, p, area, counts);
    void next.el.offsetWidth;
    next.el.style.transition = `opacity ${ms}ms linear`; next.el.style.opacity = '1';
    this.fade = { from: performance.now(), ms, old, colors: this.colors };
    this.colors = this.tint(counts);
    setTimeout(() => {
      if (this.destroyed) return;
      this.fade = null; old.el.style.visibility = 'hidden'; old.ctx.transferFromImageBitmap(null); old.at = null; this.wake();
    }, ms + 40);
  }
  private place(s: Sheet) {
    if (!s.at) return;
    const { x, y, k } = this.view;
    s.el.style.transform = `translate3d(${(s.at.x - x) * k}px, ${(s.at.y - y) * k}px, 0) scale(${k / s.at.k})`;
  }

  /** Dots, hover and selection: small, so drawn fresh every frame at full sharpness. */
  private overlay() {
    const ctx = this.top.getContext('2d')!, { w, h } = this.size, v = this.view, p = this.palette;
    ctx.setTransform(this.dpr, 0, 0, this.dpr, 0, 0); ctx.clearRect(0, 0, w, h);
    const old = this.fade?.colors, t = this.fade ? Math.min(1, (performance.now() - this.fade.from) / this.fade.ms) : 1;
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
      const now = this.colorOf(q.id), c = old ? mix(old.get(q.id) ?? now, now, t) : now;
      dot(q, small, c, css(mix(c, p.paper, 0.42)), 1);
    }
    ctx.globalAlpha = 1;
    const outline = (id: CountryId, color: string, width: number, fill: boolean) => {
      const q = this.world.byId.get(id)!;
      ctx.save();
      ctx.translate(w / 2 - v.x * v.k, h / 2 - v.y * v.k); ctx.scale(v.k, v.k); ctx.lineJoin = 'round';
      for (const g of q.shapes) {
        const path = this.anim || this.wheel ? this.coarse(g) : this.fine(g);
        ctx.fillStyle = fill ? css(this.covered ? mix(this.colorOf(id), p.hot, 0.5) : this.colorOf(id)) : css(p.paper, 0.1); ctx.fill(path, 'evenodd');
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

  private fine(g: Shape): Path2D {
    let path = this.paths.get(g);
    if (!path) this.paths.set(g, (path = trace(g.rings, new Path2D(), true)));
    return path;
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
    this.repaint(now, busy);
    this.place(this.base); this.place(this.front); if (this.fade) this.place(this.fade.old);
    this.overlay(); this.onMove();
    const at = this.front.at, { view: v, w, h } = this.wanted(), stale = !at || at.k !== v.k || at.x !== v.x || at.y !== v.y || this.front.w !== w || this.front.h !== h;
    // While a picture is being drawn there is nothing to do until it arrives, unless something moves.
    if (busy || this.fade || (!this.painting && (stale || this.baseFor !== this.front.counts || (this.counts !== this.front.counts && !this.covered)))) this.wake();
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
    const to = id ?? (this.covered && !covered ? this.selected : null), moves = covered || this.covered; // leaving a crate: step back and look around where I was
    this.selected = id; this.covered = covered;
    if (to && moves) this.flyTo(frame(to, this.size, this.world, covered)); else this.wake();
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
