import { CRATE, project } from './pose';

/**
 * A small crate on a shelf: the same boards seen by the same camera as the big one, but filled to the front and with a taller
 * front board to carry its name. Everything here is worked out once and drawn flat, so a shelf full of crates costs nothing.
 */
const H = 0.6, RIM = 0.034, W = CRATE.width / 2, F = CRATE.front, B = -0.64, LEAN = (9 * Math.PI) / 180;
type P = [x: number, y: number];
const at = (x: number, y: number, z: number): P => { const p = project(x, y, z); return [p.x, p.y]; };
const [HALF, MOUTH] = at(W + RIM, H, F + RIM), [FOOT, BOTTOM] = at(W + RIM, 0, F + RIM);

/** Upright sleeves from front to back, as boxes: where the top edge is and how wide. */
const standing = (z: number, tall = 1): { half: number; top: number } => { const [half, top] = at(0.5, tall * Math.cos(LEAN), z - tall * Math.sin(LEAN)); return { half, top }; };
const rows = [0.24, 0.07, -0.1, -0.26].map((z) => standing(z)), card = standing(-0.4, 1.015);
const TAB = 0.125;
const TOP = card.top - TAB - 0.01, TALL = BOTTOM - TOP, WIDE = HALF * 2;

const pc = (v: number) => `${(v * 100).toFixed(2)}%`;
const box = ({ half, top }: { half: number; top: number }) => ({ left: pc((HALF - half) / WIDE), width: pc((half * 2) / WIDE), top: pc((top - TOP) / TALL) });
const poly = (...p: P[]) => p.map(([x, y]) => `${(x * 1000).toFixed(1)},${(y * 1000).toFixed(1)}`).join(' ');
const wall = (s: 1 | -1) => poly(at(s * W, H, B), at(s * W, H, F), at(s * W, 0, F), at(s * W, 0, B));
const edge = (s: 1 | -1) => poly(at(s * W, H, B), at(s * (W + RIM), H, B - RIM), at(s * (W + RIM), H, F + RIM), at(s * W, H, F));

export const MINI = {
  ratio: `${WIDE.toFixed(4)} / ${TALL.toFixed(4)}`,
  view: [-HALF, TOP, WIDE, TALL].map((v) => (v * 1000).toFixed(1)).join(' '),
  sleeves: rows.map(box),
  card: box(card),
  tab: { height: pc(TAB / TALL), top: pc((card.top - TAB - TOP) / TALL) },
  floor: poly(at(-W, 0, B), at(W, 0, B), at(W, 0, F), at(-W, 0, F)),
  back: poly(at(-W, H, B), at(W, H, B), at(W, 0, B), at(-W, 0, B)),
  walls: [wall(-1), wall(1)],
  rims: [edge(-1), edge(1), poly(at(-W - RIM, H, B - RIM), at(W + RIM, H, B - RIM), at(W, H, B), at(-W, H, B))],
  front: poly([-HALF, MOUTH], [HALF, MOUTH], [FOOT, BOTTOM], [-FOOT, BOTTOM]),
  face: { top: pc((MOUTH - TOP) / TALL), clipPath: `polygon(0 0, 100% 0, ${pc((HALF + FOOT) / WIDE)} 100%, ${pc((HALF - FOOT) / WIDE)} 100%)` },
  /** For a sleeve flying in: how wide it is once inside, where the top of the front board is, and where its own top edge comes to rest. As shares of the crate. */
  landing: { width: (rows[0].half * 2) / WIDE, mouth: (MOUTH - TOP) / TALL, top: (rows[0].top - TOP) / TALL },
};
