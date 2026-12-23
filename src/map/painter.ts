import type { CountryId } from '@shared/types';
import type { Shape, World } from './geometry';
import { css, heat, heatColor, mix, topOf, type Palette } from './heat';
import type { View } from './view';

export type Tally = Record<CountryId, number | null> | null;
/** One picture of the land. `view`: the world point in its middle, and the zoom. w and h: its size in CSS pixels. */
export type Job = { view: View; w: number; h: number; dpr: number; counts: Tally };
export type Painted = { bitmap: ImageBitmap; ms: number };

/** The sea is pressed like a record: fine rings with a wider gap between the tracks. In world units, around the middle of the map. */
const GROOVE = 5.4, TRACK = 15, GAP = 11;
const GLOW = 8; // the light is drawn at an eighth of the size: a blur this wide has no detail to lose
const LIT = 0.34; // from this much heat a country gives light

/** Draws land, sea and glow. It lives in a worker, so the page never waits for a drawing. */
export class Painter {
  private paths = new Map<Shape, Path2D>();
  private borders = new Path2D();
  private canvas = new OffscreenCanvas(1, 1); private raw = new OffscreenCanvas(1, 1); private light = new OffscreenCanvas(1, 1);

  constructor(private world: World, private palette: Palette) {
    for (const s of world.shapes) this.paths.set(s, trace(s.rings, new Path2D(), true));
    for (const b of world.borders) trace([b], this.borders, false);
  }

  paint({ view: v, w, h, dpr, counts }: Job): Painted {
    const began = performance.now(), { canvas, palette: p, world } = this, W = Math.round(w * dpr), H = Math.round(h * dpr), f = dpr * v.k, ox = W / 2 - v.x * f, oy = H / 2 - v.y * f;
    if (canvas.width !== W || canvas.height !== H) { canvas.width = W; canvas.height = H; }
    const ctx = canvas.getContext('2d', { alpha: false })!, max = topOf(counts ? Object.values(counts) : []), halfW = w / 2 / v.k, halfH = h / 2 / v.k;
    const at = () => ctx.setTransform(f, 0, 0, f, ox, oy), of = (g: Shape) => (g.country ? counts?.[g.country] ?? null : null);
    const seen = world.shapes.filter((g) => g.name !== 'Antarctica' && g.box[2] > v.x - halfW && g.box[0] < v.x + halfW && g.box[3] > v.y - halfH && g.box[1] < v.y + halfH);

    ctx.setTransform(1, 0, 0, 1, 0, 0);
    ctx.fillStyle = css(p.sea); ctx.fillRect(0, 0, W, H);
    at(); this.grooves(ctx, v, halfW, halfH);
    const lit = this.glow(seen.map((g) => [g, heat(of(g) ?? 0, max)] as const), dpr, f, ox, oy, W, H);
    const shine = (alpha: number) => {
      if (!lit) return;
      ctx.setTransform(1, 0, 0, 1, 0, 0); ctx.globalCompositeOperation = 'lighter'; ctx.globalAlpha = alpha; ctx.imageSmoothingQuality = 'medium';
      ctx.drawImage(this.light, 0, 0, W, H);
      ctx.globalCompositeOperation = 'source-over'; ctx.globalAlpha = 1; at();
    };
    shine(0.55);
    ctx.lineJoin = 'round';
    for (const g of seen) {
      ctx.fillStyle = css(g.country ? heatColor(p, of(g), max) : mix(p.sea, p.zero, 0.45));
      ctx.fill(this.paths.get(g)!, 'evenodd');
    }
    // Dark lines cut the counted land apart; countries still waiting for a number are hollow, with a thin outline.
    ctx.strokeStyle = css(p.sea); ctx.lineWidth = Math.min(1.1, 0.55 + v.k * 0.05) / v.k; ctx.stroke(this.borders);
    ctx.strokeStyle = css(mix(p.line, p.paper, 0.1)); ctx.lineWidth = 0.7 / v.k;
    for (const g of seen) if (g.country && of(g) === null) ctx.stroke(this.paths.get(g)!);
    shine(0.13); // some of it falls on the neighbors
    return { bitmap: canvas.transferToImageBitmap(), ms: performance.now() - began };
  }

  private grooves(ctx: OffscreenCanvasRenderingContext2D, { x, y, k }: View, halfW: number, halfH: number) {
    const [x0, y0, x1, y1] = this.world.box, cx = (x0 + x1) / 2, cy = (y0 + y1) / 2;
    const dx = Math.abs(x - cx), dy = Math.abs(y - cy), near = Math.hypot(Math.max(0, dx - halfW), Math.max(0, dy - halfH)), far = Math.min(900, Math.hypot(dx + halfW, dy + halfH));
    ctx.beginPath();
    for (let r = 26, n = 0; r < far; r += n % TRACK === 0 ? GAP : GROOVE) { n++; if (r > near) { ctx.moveTo(cx + r, cy); ctx.arc(cx, cy, r, 0, 2 * Math.PI); } }
    ctx.strokeStyle = css(this.palette.paper, 0.045); ctx.lineWidth = 1 / k; ctx.stroke();
  }

  /** Light from the busiest countries. False when nothing in view is hot enough to give any. */
  private glow(seen: (readonly [Shape, number])[], dpr: number, f: number, ox: number, oy: number, W: number, H: number): boolean {
    const hot = seen.filter(([, t]) => t > LIT);
    if (!hot.length) return false;
    const { raw, light } = this, w = Math.ceil(W / GLOW), h = Math.ceil(H / GLOW);
    raw.width = light.width = w; raw.height = light.height = h; // also clears both
    const c = raw.getContext('2d')!, out = light.getContext('2d')!;
    c.setTransform(f / GLOW, 0, 0, f / GLOW, ox / GLOW, oy / GLOW);
    c.fillStyle = css(this.palette.hot);
    for (const [g, t] of hot) { c.globalAlpha = Math.min(1, ((t - LIT) / 0.5) ** 1.3); c.fill(this.paths.get(g)!, 'evenodd'); }
    out.globalCompositeOperation = 'lighter';
    for (const [px, alpha] of [[2.2, 0.75], [8, 0.8]] as const) { out.filter = `blur(${px * dpr}px)`; out.globalAlpha = alpha; out.drawImage(raw, 0, 0); }
    return true;
  }
}

export function trace(rings: Float32Array[], path: Path2D, close: boolean): Path2D {
  for (const r of rings) {
    path.moveTo(r[0], r[1]);
    for (let i = 2; i < r.length; i += 2) path.lineTo(r[i], r[i + 1]);
    if (close) path.closePath();
  }
  return path;
}
