import type { CountryId } from '@shared/types';
import { WORLD_W, type Point, type World } from './geometry';

/** x, y: the world point in the middle of the window. k: screen pixels per world unit. */
export type View = { x: number; y: number; k: number };
export type Size = { w: number; h: number; top: number /* height of the top strip */ };

export const toScreen = (v: View, s: Size, [x, y]: Point): Point => [(x - v.x) * v.k + s.w / 2, (y - v.y) * v.k + s.h / 2];
export const toWorld = (v: View, s: Size, px: number, py: number): Point => [(px - s.w / 2) / v.k + v.x, (py - s.h / 2) / v.k + v.y];

const wide = (s: Size) => s.w / WORLD_W;
export const minK = (s: Size): number => wide(s) * 0.96;
export const maxK = (s: Size): number => Math.max(wide(s), 1) * 60;

/** Keeps some of the world in the window at all times. */
export function clamp(v: View, s: Size, world: World): View {
  const k = Math.min(maxK(s), Math.max(minK(s), v.k)), [x0, y0, x1, y1] = world.box;
  const hold = (c: number, lo: number, hi: number, half: number) => {
    const slack = half * 0.55, a = lo + half - slack, b = hi - half + slack;
    return a > b ? (lo + hi) / 2 : Math.min(b, Math.max(a, c));
  };
  return { k, x: hold(v.x, x0, x1, s.w / 2 / k), y: hold(v.y, y0, y1, s.h / 2 / k) };
}

/** The whole world on a desktop. On a tall phone, one that fills a good part of the height, centred on the Atlantic. */
export function home(s: Size, world: World): View {
  const [x0, y0, x1, y1] = world.box, tall = ((s.h - s.top) * 0.62) / (y1 - y0), k = Math.max(minK(s), Math.min(tall, wide(s) * 2.3));
  const y = (y0 + y1) / 2 - s.top / 2 / k;
  return clamp({ x: k > wide(s) * 1.05 ? x0 + (x1 - x0) * 0.44 : (x0 + x1) / 2, y, k }, s, world);
}

/** After the window changed size: still the whole world if that is what I was looking at, else the same place as large as before. */
export function refit(v: View, was: Size, now: Size, world: World): View {
  const h = home(was, world), near = (a: number, b: number) => Math.abs(a - b) * h.k < 2;
  return near(v.x, h.x) && near(v.y, h.y) && Math.abs(v.k / h.k - 1) < 0.01 ? home(now, world) : clamp({ ...v, k: (v.k * now.w) / was.w }, now, world);
}

/** Where to look when a country is picked. Covered: it fits between the top strip and the crate, which starts 22% of the way down. */
export function frame(id: CountryId, s: Size, world: World, covered: boolean): View {
  const p = world.byId.get(id)!, [x0, y0, x1, y1] = p.box;
  const w = Math.max(0.01, x1 - x0), h = Math.max(0.01, y1 - y0), cx = (x0 + x1) / 2, cy = (y0 + y1) / 2;
  if (!covered) {
    const k = Math.max(home(s, world).k, Math.min((s.w * 0.42) / w, (s.h * 0.42) / h, Math.max(wide(s), 0.8) * 3.6));
    return clamp({ x: cx, y: cy, k }, s, world);
  }
  const top = s.top + 10, bottom = Math.max(top + 64, s.h * 0.22 - 12);
  // Tiny states keep some of their surroundings in view.
  const k = Math.min((s.w * 0.7) / w, (bottom - top) / h, Math.max(wide(s), 0.8) * (p.dot ? 9 : 30));
  return { x: cx, y: cy + (s.h / 2 - (top + bottom) / 2) / k, k };
}

/**
 * A flight that zooms out, travels and zooms in along the path that feels shortest (van Wijk and Nuij, 2003).
 * Returns the position for t in 0..1 and how long the path is.
 */
export function flight(a: View, b: View, s: Size): { at: (t: number) => View; length: number } {
  const rho = 1.3, w0 = s.w / a.k, w1 = s.w / b.k, dx = b.x - a.x, dy = b.y - a.y, d = Math.hypot(dx, dy);
  if (d < 1e-6 * w0 || d < 1e-9) {
    const r = Math.log(w1 / w0);
    return { length: Math.abs(r) / rho, at: (t) => ({ x: a.x + t * dx, y: a.y + t * dy, k: s.w / (w0 * Math.exp(t * r)) }) };
  }
  const r2 = rho * rho, r4 = r2 * r2;
  const b0 = (w1 * w1 - w0 * w0 + r4 * d * d) / (2 * w0 * r2 * d), b1 = (w1 * w1 - w0 * w0 - r4 * d * d) / (2 * w1 * r2 * d);
  const r0 = Math.log(Math.sqrt(b0 * b0 + 1) - b0), r1 = Math.log(Math.sqrt(b1 * b1 + 1) - b1), length = (r1 - r0) / rho;
  return {
    length,
    at: (t) => {
      if (t >= 1) return { ...b };
      const q = t * length, u = (w0 / (r2 * d)) * (Math.cosh(r0) * Math.tanh(rho * q + r0) - Math.sinh(r0));
      return { x: a.x + u * dx, y: a.y + u * dy, k: (s.w * Math.cosh(rho * q + r0)) / (w0 * Math.cosh(r0)) };
    },
  };
}
