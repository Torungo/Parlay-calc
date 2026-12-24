/**
 * The land of the planet. `npx tsx tools/planet.ts` writes src/planet/land.bin (gzip).
 *
 * The file holds lines, no surfaces: every piece of coast and every border once, with the country on its left and on its right. That is all the
 * page needs. It lets the graphics card work out how far every spot is from the nearest line (src/planet/maps.ts), and everything else follows
 * from that distance: what is land, the seams, the bevels, the light on the water next to a coast.
 *
 * A border is as exact as its smaller country needs. When I stand in a country it fills the ground around me, whatever its size, so Malta
 * gets every bend the source has, and the coast of Canada only the ones that show.
 */
import { readFileSync, writeFileSync } from 'node:fs';
import { createRequire } from 'node:module';
import { gzipSync } from 'node:zlib';
import type { GeometryCollection, Topology } from 'topojson-specification';
import { COUNTRIES } from '../shared/countries';
import { countryAt, countryForShape } from '../shared/countries/shapes';
import { encode, NOBODY, type Line } from '../src/planet/land';
import places from '../src/core/places.json';

/** How far a line may be off, as a share of the half width of the country. */
const EXACT = 0.003;
/** The file counts in finer steps than the source, or small countries would get their staircase back. */
const FINER = [8, 4] as const;
/** Bends shorter than this share of the half width are smoothed away: seen from the ground they are only teeth. Never more than this many degrees, or the coasts look melted from orbit. */
const FLOW = 0.095, FLOW_MOST = 0.32;
/** Islands smaller than this share of the country's half width, squared, are left out. */
const SPECK = 0.0085;

type Shape = { type: string; id?: string; properties: { name: string }; arcs: number[][] | number[][][] };
const source = JSON.parse(readFileSync(createRequire(import.meta.url).resolve('world-atlas/countries-10m.json'), 'utf8')) as Topology<{ countries: GeometryCollection<{ name: string }> }>;
const { scale: [kx, ky], translate: [tx, ty] } = source.transform!;

const number = new Map(COUNTRIES.map((c, i) => [c.id, i + 1]));
/** What the finer map has and the coarser one, for which shapes.ts was written, does not. */
const MORE: Record<string, string> = { Tuvalu: 'TV', Gibraltar: 'GB', Baikonur: 'KZ', 'USNB Guantanamo Bay': 'CU', Dhekelia: 'CY', Akrotiri: 'CY', 'Cyprus U.N. Buffer Zone': 'CY' };
/** Reefs and rocks nobody lives on, most of them claimed by several. */
const ROCKS = new Set(['Spratly Is.', 'Scarborough Reef', 'Bajo Nuevo Bank', 'Serranilla Bank', 'Clipperton I.', 'Coral Sea Is.', 'U.S. Minor Outlying Is.']);
const owner = (s: Shape): number => number.get(countryForShape(s.id, s.properties.name) ?? MORE[s.properties.name] ?? '') ?? NOBODY;
const half = (n: number): number => (n === NOBODY ? 12 : (places as unknown as Record<string, number[]>)[COUNTRIES[n - 1].id][2]);

// ---------- Which country is on which side of each arc ----------
type P = [x: number, y: number]; // in steps of the source
const arcs = source.arcs.map((a) => { let x = 0, y = 0; return a.map(([dx, dy]) => [x += dx, y += dy] as P); });
const left = new Int16Array(arcs.length), right = new Int16Array(arcs.length); // 0 = water
const dropped = new Set<number>();
const shapes = source.objects.countries.geometries as unknown as Shape[];
const DEG = 180 / Math.PI, sine = (y: number): number => Math.sin((y * ky + ty) / DEG);
const area = (ring: number[]): number => { // on the sphere, in square degrees; positive when it runs clockwise, that is when the land is on its right
  let s = 0;
  for (const i of ring) { const a = arcs[i < 0 ? ~i : i]; for (let k = 1; k < a.length; k++) { const [p, q] = i < 0 ? [a[a.length - k], a[a.length - k - 1]] : [a[k - 1], a[k]]; let dx = q[0] - p[0]; if (Math.abs(dx) > 5e4) dx -= Math.sign(dx) * 1e5; s += dx * kx * (sine(p[1]) + sine(q[1])) / 2 * DEG; } }
  return s;
};
let sides = 0, wrong = 0;
for (const s of shapes) {
  if (ROCKS.has(s.properties.name)) continue;
  const polygons = (s.type === 'Polygon' ? [s.arcs] : s.arcs) as number[][][], state = countryForShape(s.id, s.properties.name);
  // Guadeloupe, Martinique, French Guiana and Réunion are pieces of France in the source.
  const whose = polygons.map(([[i]]) => { const [x, y] = arcs[i < 0 ? ~i : i][0], id = countryAt(state, x * kx + tx, y * ky + ty); return id === state ? owner(s) : number.get(id!)!; });
  const sizes = polygons.map((p) => Math.abs(area(p[0])));
  polygons.forEach((rings, k) => {
    const n = whose[k], largest = Math.max(...sizes.filter((_, j) => whose[j] === n)), least = (SPECK * half(n)) ** 2;
    if (n !== NOBODY && sizes[k] < least && sizes[k] < largest && rings.length === 1 && rings[0].length === 1) { dropped.add(rings[0][0] < 0 ? ~rings[0][0] : rings[0][0]); return; }
    rings.forEach((ring, r) => { sides++; if (r === 0 && sizes[k] > 0.01 && Math.abs(sizes[k]) < 1000 && area(ring) < 0) wrong++; for (const i of ring) { if (i < 0) left[~i] = n; else right[i] = n; } });
  });
}
console.log(`${sides} rings, ${wrong} run the other way, ${dropped.size} specks left out`);

// ---------- A line that flows ----------
/** Takes steps and teeth out of a line, the ones in the source's grid too, without shrinking it (Taubin: a step in, a slightly larger step out). `wave`: the shortest bend that stays, in degrees. */
function smooth(line: P[], wave: number): P[] {
  const c = Math.max(0.1, Math.cos((line[line.length >> 1][1] * ky + ty) / DEG)), p = line.map(([x, y]) => [x * kx * c, y * ky]), closed = line[0][0] === line[line.length - 1][0] && line[0][1] === line[line.length - 1][1];
  let whole = 0; for (let i = 1; i < p.length; i++) whole += Math.hypot(p[i][0] - p[i - 1][0], p[i][1] - p[i - 1][1]);
  const n = Math.max(closed ? 12 : 2, Math.round(whole / (wave / 8))), at: number[][] = []; if (!closed && whole < wave * 0.6) return line;
  for (let i = 0, k = 1, done = 0; i <= n; i++) { // evenly spaced
    const goal = whole * i / n; let l = Math.hypot(p[k][0] - p[k - 1][0], p[k][1] - p[k - 1][1]);
    while (done + l < goal && k < p.length - 1) { done += l; k++; l = Math.hypot(p[k][0] - p[k - 1][0], p[k][1] - p[k - 1][1]); }
    const t = l ? Math.min(1, (goal - done) / l) : 0; at.push([p[k - 1][0] + (p[k][0] - p[k - 1][0]) * t, p[k - 1][1] + (p[k][1] - p[k - 1][1]) * t]);
  }
  for (let pass = 0; pass < 44; pass++) {
    const by = pass % 2 ? -0.53 : 0.5, was = at.map((q) => [...q]);
    for (let i = closed ? 0 : 1; i < n; i++) { const a = was[(i - 1 + n) % n], b = was[closed ? (i + 1) % n : i + 1]; for (const k of [0, 1]) at[i][k] += by * ((a[k] + b[k]) / 2 - was[i][k]); }
    if (closed) at[n] = [...at[0]];
  }
  return at.map(([x, y], i) => (!closed && i === 0 ? line[0] : !closed && i === n ? line[line.length - 1] : [x / c / kx, y / ky]));
}

// ---------- Fewer points ----------
/** Visvalingam: takes the point away that changes the shape least, again and again. Areas in square degrees, true to scale at that latitude. */
function thin(line: P[], least: number): P[] {
  const n = line.length; if (n < 3) return line;
  const prev = line.map((_, i) => i - 1), next = line.map((_, i) => i + 1), worth = new Float64Array(n).fill(Infinity);
  const at = (i: number): number => { const [ax, ay] = line[prev[i]], [bx, by] = line[i], [cx, cy] = line[next[i]]; return Math.abs((bx - ax) * (cy - ay) - (cx - ax) * (by - ay)) / 2 * kx * ky * Math.cos((by * ky + ty) / DEG); };
  // A heap with old entries left in it: they are skipped when they come up.
  const heap: [number, number][] = [], push = (w: number, i: number) => { let k = heap.push([w, i]) - 1; while (k) { const up = (k - 1) >> 1; if (heap[up][0] <= heap[k][0]) break; [heap[up], heap[k]] = [heap[k], heap[up]]; k = up; } };
  const pop = (): [number, number] => { const top = heap[0], end = heap.pop()!; if (heap.length) { heap[0] = end; for (let k = 0; ;) { let m = k; for (const c of [2 * k + 1, 2 * k + 2]) if (c < heap.length && heap[c][0] < heap[m][0]) m = c; if (m === k) break; [heap[m], heap[k]] = [heap[k], heap[m]]; k = m; } } return top; };
  for (let i = 1; i < n - 1; i++) push(worth[i] = at(i), i);
  const closed = line[0][0] === line[n - 1][0] && line[0][1] === line[n - 1][1]; let left = n;
  while (heap.length && left > (closed ? 5 : 2)) {
    const [w, i] = pop(); if (w !== worth[i]) continue; if (w >= least) break;
    worth[i] = -1; left--; next[prev[i]] = next[i]; prev[next[i]] = prev[i];
    for (const j of [prev[i], next[i]]) if (j > 0 && j < n - 1) push(worth[j] = Math.max(w, at(j)), j);
  }
  return line.filter((_, i) => worth[i] >= 0);
}

const lines: Line[] = [], edge = 1e5; // the date line, where the source is cut open
/** Where land lies across the date line, so that a row of the raster knows what it starts with: from, to, country. */
const across: [from: number, to: number, land: number][] = [];
let before = 0, after = 0;
arcs.forEach((arc, i) => {
  const l = left[i], r = right[i]; if (l === r || dropped.has(i)) return; // both sides the same country: Hong Kong and China
  const size = Math.min(l ? half(l) : Infinity, r ? half(r) : Infinity), off = EXACT * size, step = Math.max(0, Math.floor(Math.log2(off / 2.2 / kx * FINER[0])));
  const cut = (p: P): boolean => p[0] <= 0 || p[0] >= edge;
  let piece: P[] = [];
  const flush = () => {
    if (piece.length > 1) { before += piece.length; const points = thin(smooth(piece, Math.min(FLOW_MOST, Math.max(0.013, FLOW * size))), off * off * 1.1).map(([x, y]) => [Math.round(x * FINER[0]), Math.round(y * FINER[1])] as P); after += points.length; lines.push({ left: l, right: r, step, points }); }
    piece = [];
  };
  arc.forEach((p, k) => {
    if (k && cut(p) && cut(arc[k - 1])) { // both halves of the country have this edge, the second one a step off at times
      flush(); const a = Math.min(p[1], arc[k - 1][1]), b = Math.max(p[1], arc[k - 1][1]), same = across.find((q) => q[2] === (l || r) && a < q[1] && b > q[0]);
      if (same) { same[0] = Math.min(same[0], a); same[1] = Math.max(same[1], b); } else if (a < b) across.push([a, b, l || r]);
    } else if (k && Math.abs(p[0] - arc[k - 1][0]) > edge / 2) flush();
    piece.push(p);
  });
  flush();
});
// Antarctica goes round the pole, so the source has no edge there: its coast meets the date line in one point.
across.push([Math.round((-90 - ty) / ky), Math.min(...arcs.flatMap((a) => a.filter((p) => p[0] <= 0).map((p) => p[1]))), NOBODY]);

lines.sort((a, b) => Math.min(a.left || 999, a.right || 999) - Math.min(b.left || 999, b.right || 999));
const raw = encode({ kx: kx / FINER[0], ky: ky / FINER[1], tx, ty, lines, across: across.map(([a, b, n]) => [a * FINER[1], b * FINER[1], n]) }), packed = gzipSync(raw, { level: 9 });
writeFileSync(new URL('../src/planet/land.bin', import.meta.url), packed);
const segments = lines.reduce((n, l) => n + l.points.length - 1, 0);
console.log(across.map(([a, b, n]) => `${(a * ky + ty).toFixed(3)}..${(b * ky + ty).toFixed(3)} ${COUNTRIES[n - 1]?.id ?? 'nobody'}`).join(', '));
console.log(`${lines.length} lines, ${before} points made ${after}, ${segments} pieces, ${raw.length} bytes, ${packed.length} gzipped`);
