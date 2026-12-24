/** Where the camera lands in each country, and how large the country is. `npx tsx tools/places.ts` writes src/core/places.json. */
import { readFileSync, writeFileSync } from 'node:fs';
import { createRequire } from 'node:module';
import { geoArea, geoCentroid, geoContains, geoDistance } from 'd3-geo';
import type { Feature, FeatureCollection, Geometry, Polygon } from 'geojson';
import { feature } from 'topojson-client';
import type { GeometryCollection, Topology } from 'topojson-specification';
import { COUNTRIES } from '../shared/countries';
import { countryAt, countryForShape, isMainShape } from '../shared/countries/shapes';

const topology = JSON.parse(readFileSync(createRequire(import.meta.url).resolve('world-atlas/countries-50m.json'), 'utf8')) as Topology<{ countries: GeometryCollection<{ name: string }> }>;
const shapes = (feature(topology, topology.objects.countries) as FeatureCollection<Geometry, { name: string }>).features;
const polygons = (f: Feature<Geometry>): Polygon[] => (f.geometry.type === 'Polygon' ? [f.geometry] : f.geometry.type === 'MultiPolygon' ? f.geometry.coordinates.map((coordinates) => ({ type: 'Polygon', coordinates })) : []);
const DEG = 180 / Math.PI, out: Record<string, [number, number, number]> = {};
for (const c of COUNTRIES) {
  const parts = shapes.filter((f) => isMainShape(f.id, f.properties.name)).flatMap((f) => { const owner = countryForShape(f.id, f.properties.name); return owner === c.id || (owner === 'FR' && !c.shapeId) ? polygons(f).map((p) => ({ p, a: geoArea(p), at: geoCentroid(p) })).filter((x) => countryAt(owner, x.at[0], x.at[1]) === c.id) : []; }).sort((a, b) => b.a - a.a);
  if (!parts.length) { out[c.id] = [c.lon, c.lat, 0.1]; continue; }
  // The main land, and islands that are large or close by. Not French Guiana, not Alaska.
  const main = parts[0], sum = parts.reduce((n, x) => n + x.a, 0), scattered = main.a / sum < 0.45;
  const near = parts.filter((x) => x === main || (scattered ? geoDistance(x.at, main.at) * DEG < 14 : x.a > main.a * 0.12 && geoDistance(x.at, main.at) < Math.sqrt(main.a) * 1.3));
  let x = 0, y = 0, z = 0;
  for (const { a, at: [lon, lat] } of near) { const l = lon / DEG, p = lat / DEG; x += a * Math.cos(p) * Math.sin(l); y += a * Math.sin(p); z += a * Math.cos(p) * Math.cos(l); }
  let lon = Math.atan2(x, z) * DEG, lat = Math.atan2(y, Math.hypot(x, z)) * DEG;
  // Half the width that holds nearly all of its outline, seen from the middle.
  const outline = near.flatMap((n) => n.p.coordinates[0] as [number, number][]), from = (at: [number, number]): number[] => outline.map((q) => geoDistance(q, at) * DEG).sort((a, b) => a - b);
  // The middle of Vietnam is in Laos, that of the Philippines in the sea. The crate has to stand on the country itself: then it is the roomiest spot that is still close to the middle.
  const half = from([lon, lat])[Math.floor(outline.length * 0.9)], inside = (at: [number, number]): boolean => near.some((n) => geoContains(n.p, at));
  if (!inside([lon, lat]) || from([lon, lat])[0] < half * 0.07) {
    let best = -Infinity, spot: [number, number] = [lon, lat]; const middle: [number, number] = [lon, lat], wide = Math.max(...outline.map((q) => geoDistance(q, middle) * DEG)), n = 44;
    for (let i = -n; i <= n; i++) for (let j = -n; j <= n; j++) { const at: [number, number] = [middle[0] + (i / n) * wide / Math.cos(middle[1] / DEG), middle[1] + (j / n) * wide]; if (!inside(at)) continue; const room = Math.min(from(at)[0], half * 0.35), score = room - 0.3 * geoDistance(at, middle) * DEG; if (score > best) { best = score; spot = at; } }
    [lon, lat] = spot;
  }
  const d = from([lon, lat]);
  out[c.id] = [Math.round(lon * 100) / 100, Math.round(lat * 100) / 100, Math.round(Math.max(0.05, d[Math.floor(d.length * 0.9)]) * 100) / 100];
}
writeFileSync(new URL('../src/core/places.json', import.meta.url), `${JSON.stringify(out).replaceAll('],"', '],\n"')}\n`);
console.log(Object.entries(out).filter(([id]) => 'PA US FR RU TV ID CL JP GB NO MV FJ KI NZ GR VA'.includes(id)).map(([id, v]) => `${id} ${v.join(' ')}`).join('\n'));
