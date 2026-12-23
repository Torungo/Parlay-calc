import { geoNaturalEarth1, geoPath, type GeoContext } from 'd3-geo';
import { feature, mesh } from 'topojson-client';
import type { FeatureCollection, Geometry } from 'geojson';
import type { GeometryCollection, Topology } from 'topojson-specification';
import type { CountryId } from '@shared/types';
import { COUNTRIES } from '@shared/countries';
import { countryForShape, isMainShape } from '@shared/countries/shapes';

/** Everything here is projected once, into a world this many units wide. Zooming only multiplies. */
export const WORLD_W = 1000;
export type Box = [x0: number, y0: number, x1: number, y1: number];
export type Point = [x: number, y: number];
/** Closed rings as flat x,y pairs. */
export type Shape = { country: CountryId | null; name: string; main: boolean; rings: Float32Array[]; box: Box };
export type Place = {
  id: CountryId;
  /** Label point: where the dot sits and where a flight ends. */
  at: Point;
  /** The mainland and what lies close to it, without far overseas parts. */
  box: Box;
  /** Longest side of that box, in world units. Zero when there is no shape. */
  span: number;
  dot: boolean;
  shapes: Shape[];
};
export type World = { shapes: Shape[]; borders: Float32Array[]; places: Place[]; byId: Map<CountryId, Place>; box: Box };
export type CountriesTopology = Topology<{ countries: GeometryCollection<{ name: string }>; land: GeometryCollection }>;

// The cut runs through the Bering Strait, so Russia, Fiji and Kiribati's main island stay whole.
const projection = geoNaturalEarth1().rotate([-11, 0]).precision(0.03).fitWidth(WORLD_W, { type: 'Sphere' });
export const project = (lon: number, lat: number): Point => projection([lon, lat]) as Point;

/** Collects path calls as plain numbers, so hit testing needs no browser. */
function collect(draw: (ctx: GeoContext) => void): Float32Array[] {
  const lines: number[][] = [];
  let line: number[] = [];
  draw({
    beginPath() {}, arc() {}, closePath() {},
    moveTo(x, y) { line = [x, y]; lines.push(line); },
    lineTo(x, y) { line.push(x, y); },
  });
  return lines.filter((l) => l.length > 2).map((l) => Float32Array.from(l));
}

const EMPTY: Box = [Infinity, Infinity, -Infinity, -Infinity];
const join = (a: Box, b: Box): Box => [Math.min(a[0], b[0]), Math.min(a[1], b[1]), Math.max(a[2], b[2]), Math.max(a[3], b[3])];
function boxOf(ring: Float32Array): Box {
  const b: Box = [...EMPTY];
  for (let i = 0; i < ring.length; i += 2) { const x = ring[i], y = ring[i + 1]; if (x < b[0]) b[0] = x; if (x > b[2]) b[2] = x; if (y < b[1]) b[1] = y; if (y > b[3]) b[3] = y; }
  return b;
}
function areaOf(r: Float32Array): number {
  let a = 0;
  for (let i = 0, j = r.length - 2; i < r.length; j = i, i += 2) a += r[j] * r[i + 1] - r[i] * r[j + 1];
  return Math.abs(a / 2);
}
const gap = (a: Box, b: Box) => Math.hypot(Math.max(0, a[0] - b[2], b[0] - a[2]), Math.max(0, a[1] - b[3], b[1] - a[3]));
const spanOf = (b: Box) => Math.max(b[2] - b[0], b[3] - b[1]);

/** Even-odd test over all rings, so holes (Lesotho in South Africa) work. */
export function inside(rings: Float32Array[], x: number, y: number): boolean {
  let hit = false;
  for (const r of rings) for (let i = 0, j = r.length - 2; i < r.length; j = i, i += 2) {
    const yi = r[i + 1], yj = r[j + 1];
    if (yi > y !== yj > y && x < ((r[j] - r[i]) * (y - yi)) / (yj - yi) + r[i]) hit = !hit;
  }
  return hit;
}

function homeBox(at: Point, rings: Float32Array[]): Box {
  const parts = rings.map((r) => ({ box: boxOf(r), area: areaOf(r) })).sort((a, b) => b.area - a.area);
  const spot: Box = [at[0], at[1], at[0], at[1]];
  if (!parts.length) return spot;
  const first = parts.filter((p) => gap(p.box, spot) === 0)[0] ?? parts.reduce((a, b) => (gap(b.box, spot) < gap(a.box, spot) ? b : a));
  let box = first.box;
  for (let grew = true; grew;) {
    grew = false;
    for (const p of parts) {
      const next = join(box, p.box);
      if (spanOf(next) <= spanOf(box) + 1e-6 && gap(p.box, box) === 0) { box = next; continue; }
      const d = gap(p.box, box) / spanOf(box);
      if ((d < 0.22 && p.area > first.area * 0.01) || (d < 1.4 && p.area > first.area * 0.6)) { if (spanOf(next) > spanOf(box) + 1e-6) grew = true; box = next; }
    }
  }
  return box;
}

export function buildWorld(topology: CountriesTopology): World {
  const land = feature(topology, topology.objects.countries) as FeatureCollection<Geometry, { name: string }>;
  const shapes = land.features.map((f): Shape => {
    const rings = collect((ctx) => geoPath(projection, ctx)(f));
    return { country: countryForShape(f.id, f.properties.name), name: f.properties.name, main: isMainShape(f.id, f.properties.name), rings, box: rings.map(boxOf).reduce(join, EMPTY) };
  });
  const owner = (g: { id?: string | number; properties?: { name: string } }) => countryForShape(g.id, g.properties?.name ?? '') ?? g.properties?.name;
  // Only lines between two different countries: no line across Cyprus or Somalia.
  const borders = collect((ctx) => geoPath(projection, ctx)(mesh(topology, topology.objects.countries, (a, b) => a !== b && owner(a as never) !== owner(b as never))));
  const places = COUNTRIES.map((c): Place => {
    const mine = shapes.filter((s) => s.country === c.id), at = project(c.lon, c.lat);
    const box = homeBox(at, mine.filter((s) => s.main).flatMap((s) => s.rings));
    return { id: c.id, at, box, span: spanOf(box), dot: c.dot, shapes: mine };
  });
  return { shapes, borders, places, byId: new Map(places.map((p) => [p.id, p])), box: [0, project(0, 78)[1], WORLD_W, project(0, -56)[1]] };
}
