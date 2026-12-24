/**
 * The canvas behind everything: one WebGL2 context, one loop, one camera. Layers draw into it. When nothing moves, nothing runs.
 */
import type { GL } from './gl';
import { clamp } from './math';
import { mood } from './mood';
import { Rig } from './rig';

/** A finger or the mouse. `nx`, `ny` run from -1 to 1 with up positive, as the camera wants them. `x`, `y`, `dx`, `dy` are CSS pixels, `vx`, `vy` CSS pixels per second. */
export type Touch = {
  type: 'move' | 'down' | 'drag' | 'up' | 'tap' | 'wheel' | 'pinch' | 'leave';
  x: number; y: number; nx: number; ny: number; dx: number; dy: number; vx: number; vy: number;
  /** pinch only: how much further apart the fingers are than a moment ago, as a factor */
  scale: number;
  finger: boolean;
};

export interface Layer {
  /** Before anything is drawn. Return true while something in this layer still moves, so the next frame comes. */
  update(dt: number, now: number): boolean;
  /**
   * Drawn before everything else, for what is seen in the polished ground: things that stand on it, upside down (y becomes -y).
   * After this the depth is cleared, and the planet's ground is laid over it, letting some of it through near the origin.
   */
  under?(): void;
  draw(): void;
  resize?(): void;
  /** Only the layer in charge gets these, see `Stage.lead`. */
  touch?(e: Touch): void;
}

const MOVED = 6; // pixels before a press becomes a drag

export class Stage {
  readonly gl: GL;
  readonly rig = new Rig();
  readonly mood = mood;
  /** CSS pixels. */
  width = 1; height = 1;
  /** Canvas pixels per CSS pixel. Falls when the graphics card cannot keep up. */
  scale = 1;
  /** 1 = everything, 0 = leave out what costs a lot of pixels (reflections, soft glows). */
  quality: 0 | 1 = 1;
  /** For people who asked their system for less motion: no idle spinning, no flights. Cut or fade instead. */
  readonly calm: boolean;
  /** Development only: time stands still until a script moves it, see still.ts. */
  readonly still: boolean;
  /** Where the pointer is, eased. For light and parallax. */
  readonly pointer = { x: 0, y: 0, over: false };
  lead: Layer | null = null;
  private layers: Layer[] = [];
  private frame = 0; private last = 0; private awake = 0;
  private slow = new Float64Array(50); private beat = 1000 / 60;
  private aim = { x: 0, y: 0 };
  private presses = new Map<number, { x: number; y: number; x0: number; y0: number; t: number; vx: number; vy: number; drag: boolean }>();
  private gone = new AbortController();

  constructor(readonly canvas: HTMLCanvasElement, opts: { calm?: boolean; still?: boolean } = {}) {
    const gl = canvas.getContext('webgl2', { antialias: true, alpha: false, stencil: false, powerPreference: 'high-performance', preserveDrawingBuffer: false });
    if (!gl) throw new Error('no-webgl');
    this.gl = gl; this.calm = opts.calm ?? false; this.still = opts.still ?? false;
    gl.enable(gl.DEPTH_TEST); gl.depthFunc(gl.LEQUAL); gl.enable(gl.CULL_FACE); gl.clearColor(0, 0, 0, 1);
    const on = <K extends keyof HTMLElementEventMap>(k: K, f: (e: HTMLElementEventMap[K]) => void, passive = true) => canvas.addEventListener(k, f, { signal: this.gone.signal, passive });
    on('pointermove', (e) => this.moved(e)); on('pointerdown', (e) => this.pressed(e)); on('pointerup', (e) => this.released(e)); on('pointercancel', (e) => this.released(e, true));
    on('pointerleave', (e) => { if (e.pointerType === 'mouse' && !this.presses.size) { this.pointer.over = false; this.tell('leave', e); } });
    on('wheel', (e) => { e.preventDefault(); const k = e.deltaMode === 1 ? 32 : e.deltaMode === 2 ? this.height : 1; this.tell('wheel', e, { dx: e.deltaX * k, dy: e.deltaY * k, scale: e.ctrlKey ? Math.exp(-e.deltaY / 120) : 1 }); }, false);
    new ResizeObserver(() => this.resize()).observe(canvas);
    document.addEventListener('visibilitychange', () => { this.last = 0; this.wake(); }, { signal: this.gone.signal });
    this.resize();
  }

  add(...layers: Layer[]): void { this.layers.push(...layers); layers.forEach((l) => l.resize?.()); this.wake(); }
  /** Something changed: draw again, and keep going until everything rests. */
  wake(): void { this.awake = 2; if (!this.frame && !document.hidden && !this.still) this.frame = requestAnimationFrame(this.tick); }

  private tick = (at: number): void => {
    this.frame = 0;
    if (document.hidden) return;
    const gap = this.last ? at - this.last : 0; this.last = at;
    if (gap) this.watch(gap);
    this.update(Math.min(0.05, gap / 1000 || 1 / 60), at / 1000); this.draw();
    if (this.awake > 0) this.frame = requestAnimationFrame(this.tick); else this.last = 0;
  };
  /** Moves everything on by `dt` seconds. */
  update(dt: number, now: number): void {
    const p = this.pointer, k = 1 - Math.exp(-dt * 9), wasX = p.x, wasY = p.y;
    p.x += (this.aim.x - p.x) * k; p.y += (this.aim.y - p.y) * k;
    let moving = Math.abs(p.x - wasX) + Math.abs(p.y - wasY) > 1e-4;
    moving = this.rig.update(dt) || moving; moving = this.mood.update(dt) || moving;
    for (const l of this.layers) moving = l.update(dt, now) || moving;
    this.awake = moving ? 2 : this.awake - 1; // one more frame after the last change, so the end of it is drawn too
  }
  draw(): void {
    const gl = this.gl;
    gl.bindFramebuffer(gl.FRAMEBUFFER, null); gl.viewport(0, 0, this.canvas.width, this.canvas.height); gl.depthMask(true); gl.clear(gl.COLOR_BUFFER_BIT | gl.DEPTH_BUFFER_BIT);
    if (this.quality && this.rig.landed > 0.2) { for (const l of this.layers) l.under?.(); gl.depthMask(true); gl.clear(gl.DEPTH_BUFFER_BIT); }
    for (const l of this.layers) l.draw();
  }

  /** Lowers the resolution when frames keep coming late, and drops the expensive extras if that is not enough. Never goes back up, so it cannot flicker. */
  private watch(gap: number): void {
    if (gap > 200) return; // a pause, not a slow frame
    this.slow[this.seen++ % 50] = gap; if (this.seen % 50) return;
    const s = this.slow.sort((a, b) => a - b), usual = s[25];
    this.beat = Math.min(this.beat, Math.max(1000 / 165, s[5]));
    // Twice in a row, so that one busy moment (loading, another program) does not cost sharpness for good.
    this.late = usual > Math.max(this.beat * 1.45, 11) ? this.late + 1 : 0; if (this.late < 2) return;
    this.late = 0; if (this.scale > 0.8) { this.cap = this.scale * 0.82; this.resize(); } else this.quality = 0;
  }
  private cap = 1.5; private seen = 0; private late = 0;

  private resize(): void {
    const w = this.canvas.clientWidth || 1, h = this.canvas.clientHeight || 1;
    this.width = w; this.height = h; this.scale = Math.min(window.devicePixelRatio || 1, this.cap, Math.sqrt(3_200_000 / (w * h)));
    const cw = Math.max(1, Math.round(w * this.scale)), ch = Math.max(1, Math.round(h * this.scale));
    if (this.canvas.width !== cw || this.canvas.height !== ch) { this.canvas.width = cw; this.canvas.height = ch; }
    this.rig.aspect = w / h; this.rig.place();
    for (const l of this.layers) l.resize?.();
    if (this.layers.length) { this.update(0, performance.now() / 1000); this.draw(); this.wake(); } // drawn at once, so a resize never flashes black
  }

  // ---------- Pointer ----------
  private tell(type: Touch['type'], e: { clientX: number; clientY: number; pointerType?: string }, more: Partial<Touch> = {}): void {
    const r = this.canvas.getBoundingClientRect(), x = e.clientX - r.left, y = e.clientY - r.top;
    this.lead?.touch?.({ type, x, y, nx: (x / this.width) * 2 - 1, ny: 1 - (y / this.height) * 2, dx: 0, dy: 0, vx: 0, vy: 0, scale: 1, finger: e.pointerType === 'touch', ...more });
    this.wake();
  }
  private moved(e: PointerEvent): void {
    this.aim.x = clamp((e.offsetX / this.width) * 2 - 1, -1, 1); this.aim.y = clamp(1 - (e.offsetY / this.height) * 2, -1, 1); this.pointer.over = true;
    const p = this.presses.get(e.pointerId);
    if (!p) { this.tell('move', e); return; }
    const dx = e.clientX - p.x, dy = e.clientY - p.y, dt = Math.max(1, e.timeStamp - p.t) / 1000;
    if (this.presses.size > 1) { // two fingers
      const other = [...this.presses].find(([id]) => id !== e.pointerId)![1], was = Math.hypot(p.x - other.x, p.y - other.y);
      p.x = e.clientX; p.y = e.clientY; p.t = e.timeStamp; p.drag = other.drag = true;
      this.tell('pinch', e, { dx: dx / 2, dy: dy / 2, scale: Math.hypot(p.x - other.x, p.y - other.y) / (was || 1) }); return;
    }
    p.x = e.clientX; p.y = e.clientY; p.t = e.timeStamp;
    const k = Math.min(1, dt * 24); p.vx += (dx / dt - p.vx) * k; p.vy += (dy / dt - p.vy) * k;
    if (!p.drag && Math.hypot(p.x - p.x0, p.y - p.y0) < MOVED) return;
    const first = !p.drag; p.drag = true;
    this.tell('drag', e, { dx: first ? p.x - p.x0 : dx, dy: first ? p.y - p.y0 : dy, vx: p.vx, vy: p.vy });
  }
  private pressed(e: PointerEvent): void {
    if (e.button !== 0) return;
    try { this.canvas.setPointerCapture(e.pointerId); } catch { /* a made-up pointer */ }
    this.presses.set(e.pointerId, { x: e.clientX, y: e.clientY, x0: e.clientX, y0: e.clientY, t: e.timeStamp, vx: 0, vy: 0, drag: false });
    this.tell('down', e);
  }
  private released(e: PointerEvent, lost = false): void {
    const p = this.presses.get(e.pointerId); if (!p) return;
    this.presses.delete(e.pointerId);
    const old = e.timeStamp - p.t > 90; // held still before letting go: no throw
    this.tell('up', e, { vx: old ? 0 : p.vx, vy: old ? 0 : p.vy });
    if (!p.drag && !lost) this.tell('tap', e);
  }
  /** Set to change the mouse pointer. */
  cursor(c: 'default' | 'pointer' | 'grab' | 'grabbing'): void { if (this.canvas.style.cursor !== c) this.canvas.style.cursor = c; }
  dispose(): void { this.gone.abort(); cancelAnimationFrame(this.frame); this.layers = []; }
}
