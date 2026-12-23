import type { CountryId } from '@shared/types';
import { inside, type Place, type Point, type World } from './geometry';
import { clamp, toScreen, toWorld, type Size, type View } from './view';

/** Half the smallest target: 24px for a mouse, 44px for a finger. */
export const REACH = { mouse: 12, touch: 22 } as const;
export type Pointer = keyof typeof REACH;

/** The country whose outline is under a world point. */
export function under(world: World, x: number, y: number): Place | null {
  for (const s of world.shapes) if (s.country && x >= s.box[0] && x <= s.box[2] && y >= s.box[1] && y <= s.box[3] && inside(s.rings, x, y)) return world.byId.get(s.country)!;
  return null;
}

/**
 * What a click at px, py means. Small countries pull the pointer in from REACH pixels away, but never take a neighbour's middle:
 * - two small ones share the space between them, the nearer one wins;
 * - inside a small neighbour, the one whose label point is nearer wins;
 * - a small country without a dot only pulls from just outside its border when the pointer is on someone else's land.
 */
export function hitTest(world: World, v: View, s: Size, px: number, py: number, pointer: Pointer = 'mouse'): CountryId | null {
  const reach = REACH[pointer], [x, y] = toWorld(v, s, px, py), on = under(world, x, y);
  let best: Place | null = null, bestD = Infinity;
  for (const p of world.places) {
    const size = p.span * v.k;
    if (!p.dot && size >= reach * 2) continue;
    if (p.dot && size >= reach * 4) continue;
    const d = Math.hypot((p.at[0] - x) * v.k, (p.at[1] - y) * v.k), r = on && on !== p && !p.dot ? Math.min(reach, size / 2 + 3) : reach;
    if (d <= r && d < bestD) { best = p; bestD = d; }
  }
  if (!best || on === best) return on?.id ?? best?.id ?? null;
  if (!on) return best.id;
  if (best.dot && on.dot === false && on.span * v.k >= reach * 3) return best.id;
  return Math.hypot((on.at[0] - x) * v.k, (on.at[1] - y) * v.k) <= bestD ? on.id : best.id;
}

/** A point on screen where a click picks this country, as far from other targets as possible. Null when this view offers none. */
export function clickPoint(world: World, v: View, s: Size, id: CountryId, pointer: Pointer = 'mouse', edge = 4): Point | null {
  const p = world.byId.get(id)!, ok = ([x, y]: Point) => x > edge && y > edge && x < s.w - edge && y < s.h - edge && hitTest(world, v, s, x, y, pointer) === id;
  // Good when it still works a few pixels to every side.
  const safe = (q: Point) => ok(q) && [[3, 0], [-3, 0], [0, 3], [0, -3]].every(([a, b]) => ok([q[0] + a, q[1] + b]));
  const at = toScreen(v, s, p.at);
  if (safe(at)) return at;
  let some: Point | null = ok(at) ? at : null;
  const [ax, ay] = toScreen(v, s, [p.box[0], p.box[1]]), [bx, by] = toScreen(v, s, [p.box[2], p.box[3]]), n = 14;
  for (let i = 0; i <= n; i++) for (let j = 0; j <= n; j++) {
    const q: Point = [ax + ((bx - ax) * i) / n, ay + ((by - ay) * j) / n];
    if (safe(q)) return q;
    if (!some && ok(q)) some = q;
  }
  return some;
}

/** The current view if the country can be clicked in it, else the gentlest zoom towards the country where it can. */
export function viewToClick(world: World, v: View, s: Size, id: CountryId, pointer: Pointer = 'mouse'): { view: View; point: Point } | null {
  const now = clickPoint(world, v, s, id, pointer);
  if (now) return { view: v, point: now };
  const [x, y] = world.byId.get(id)!.at;
  for (let k = v.k; ; k *= 1.5) {
    const view = clamp({ x, y, k }, s, world), point = clickPoint(world, view, s, id, pointer);
    if (point) return { view, point };
    if (view.k < k) return null;
  }
}
