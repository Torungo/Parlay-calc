/** The planet: which country is where, and that it turns the way a hand expects. */
import { readFileSync } from 'node:fs';
import { gunzipSync } from 'node:zlib';
import { COUNTRIES } from '@shared/countries';
import { describe, expect, it } from 'vitest';
import places from '../src/core/places.json';
import { vec3 } from '../src/core/math';
import { ORBIT, Rig, sphere } from '../src/core/rig';
import { decode, NOBODY } from '../src/planet/land';
import { follow, placeAt, Spin, SPIN, TILT, touch } from '../src/planet/motion';
import { raster, spot } from '../src/planet/raster';

const packed = readFileSync(new URL('../src/planet/land.bin', import.meta.url)), raw = gunzipSync(packed), land = decode(raw.buffer.slice(raw.byteOffset, raw.byteOffset + raw.byteLength) as ArrayBuffer);
const ids = (() => { const g = raster(land); for (;;) { const r = g.next(); if (r.done) return r.value; } })();
const at = (lon: number, lat: number): string => { const n = ids[spot(lon, lat)]; return n === 0 ? 'water' : n === NOBODY ? 'nobody' : COUNTRIES[n - 1].id; };

describe('the land', () => {
  it('fits in the budget and knows every country', () => {
    expect(packed.length).toBeLessThan(250_000);
    const seen = new Set([...land.left, ...land.right]); expect(COUNTRIES.filter((_, i) => !seen.has(i + 1)).map((c) => c.id)).toEqual([]);
  });
  it.each([['PA', -79.6, 9.1], ['FR', 2.35, 48.85], ['RU', 178, 67], ['RU', -175, 66.5], ['US', -150, 65], ['FJ', 179.3, -16.6], ['LS', 28.2, -29.6], ['HK', 114.1, 22.4], ['CN', 113, 23.5], ['PR', -66.5, 18.2], ['GP', -61.65, 16.1], ['GF', -53, 4], ['RE', 55.5, -21.1], ['SO', 44, 9.5], ['CY', 33.4, 35.3], ['GL', -40, 72], ['DK', 9.3, 56], ['water', -35, 20], ['water', 51, 42], ['nobody', 10, -89]])('finds %s at %d, %d', (id, lon, lat) => { expect(at(lon, lat)).toBe(id); });
  it('lets the crate stand on its own country, wherever the raster can show it', () => {
    const off = COUNTRIES.filter((c, i) => { const [lon, lat, half] = (places as unknown as Record<string, number[]>)[c.id]; return half > 1.2 && ![-0.18, 0, 0.18].some((dx) => [-0.18, 0, 0.18].some((dy) => ids[spot(lon + dx, lat + dy)] === i + 1)); }).map((c) => c.id);
    expect(off).toEqual([]);
  });
});

describe('turning by hand', () => {
  const orbit = (lon: number, lat: number): Rig => { const r = new Rig(); r.aspect = 16 / 9; Object.assign(r.now, { lon, lat, ...ORBIT, sx: 0.3 }); r.place(); return r; };
  it.each([[0.3, 0, 0.5, 0.3], [0.1, -0.4, 0.45, 0.2], [0.35, 0.5, 0.2, -0.3]])('keeps the place I grabbed under the pointer', (x0, y0, x1, y1) => {
    const rig = orbit(-20, 10), q = vec3(), held = { lon: 0, lat: 0 }, p = [0, 0, 0], s = vec3(); touch(q, rig, x0, y0); placeAt(held, rig, q); touch(q, rig, x1, y1); follow(rig.now, held, q); rig.place();
    sphere(p, held.lon, held.lat); const m = rig.planet; rig.onScreen(s, m[0] * p[0] + m[8] * p[2], m[1] * p[0] + m[5] * p[1] + m[9] * p[2] - 100, m[2] * p[0] + m[6] * p[1] + m[10] * p[2]);
    expect(s[0]).toBeCloseTo(x1, 3); expect(s[1]).toBeCloseTo(y1, 3);
  });
  it('goes on turning when the pointer leaves the ball, and never tips over', () => {
    const rig = orbit(0, 60), q = vec3(), held = { lon: 0, lat: 0 }; touch(q, rig, 0.3, 0); placeAt(held, rig, q); let last = rig.now.lat;
    for (let y = 0; y > -2.5; y -= 0.05) { touch(q, rig, 0.3, y); follow(rig.now, held, q); rig.place(); expect(rig.now.lat).toBeGreaterThanOrEqual(last - 1e-3); last = rig.now.lat; }
    expect(last).toBe(TILT);
  });
});

describe('the surprise', () => {
  it.each([[0, 10, 0], [170, -120, 300], [-179, 179, -40]])('from %d comes to rest on %d after about two turns', (lon, to, speed) => {
    const now = { lon, lat: 12 }, spin = new Spin(now, { lon: to, lat: -30 }, speed); let t = 0, last = lon; while (spin.step(now, 1 / 60)) t += 1 / 60;
    const turned = lon - now.lon; last = now.lon; expect(t).toBeCloseTo(SPIN, 1); expect((((last - to) % 360) + 360) % 360).toBeCloseTo(0, 6); expect(now.lat).toBeCloseTo(-30, 6); expect(turned).toBeGreaterThan(530); expect(turned).toBeLessThan(1000); expect(Math.abs(spin.rate)).toBeLessThan(2);
  });
});
