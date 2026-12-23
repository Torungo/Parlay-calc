import { readFileSync } from 'node:fs';
import { createRequire } from 'node:module';
import { describe, expect, it } from 'vitest';
import { byId, COUNTRIES } from '@shared/countries';
import { buildWorld, type CountriesTopology } from './build';
import { WORLD_W } from './geometry';
import { heat, heatColor, type Palette } from './heat';
import { clickPoint, hitTest, REACH, viewToClick } from './hit';
import { clamp, flight, frame, home, maxK, refit, toScreen, toWorld, type Size } from './view';

const world = buildWorld(JSON.parse(readFileSync(createRequire(import.meta.url).resolve('world-atlas/countries-50m.json'), 'utf8')) as CountriesTopology);
const desk: Size = { w: 1440, h: 900, top: 64 }, phone: Size = { w: 390, h: 844, top: 56 };
const ids = COUNTRIES.map((c) => c.id);

describe('the world', () => {
  it('has a place for all 197, with a shape or a dot', () => {
    expect(world.places).toHaveLength(197);
    for (const p of world.places) expect(p.dot || p.shapes.length > 0, p.id).toBe(true);
    expect(world.places.filter((p) => !p.shapes.length).map((p) => p.id)).toEqual(['TV']);
  });
  it('leaves only Antarctica, Western Sahara and the Siachen Glacier without a country', () => {
    expect(world.shapes.filter((s) => !s.country).map((s) => s.name).sort()).toEqual(['Antarctica', 'Siachen Glacier', 'W. Sahara']);
  });
});

describe('a window that changes size', () => {
  const small: Size = { w: 1040, h: 992, top: 64 };
  it('still shows the whole world when it did before', () => { expect(refit(home(small, world), small, desk, world)).toEqual(home(desk, world)); expect(refit(home(desk, world), desk, phone, world)).toEqual(home(phone, world)); });
  it('stays where I was looking otherwise', () => { const v = frame('PA', small, world, false), n = refit(v, small, desk, world); expect(n.x).toBeCloseTo(v.x); expect(n.y).toBeCloseTo(v.y); expect(n.k).toBeCloseTo((v.k * desk.w) / small.w); });
});

describe('clicking', () => {
  for (const [name, size, pointer] of [['desktop, mouse', desk, 'mouse'], ['phone, touch', phone, 'touch']] as const) {
    it(`reaches all 197 (${name})`, () => {
      const start = home(size, world), zoomed: string[] = [];
      for (const id of ids) {
        const r = viewToClick(world, start, size, id, pointer);
        expect(r, id).not.toBeNull();
        expect(r!.view.k, id).toBeLessThanOrEqual(maxK(size));
        expect(hitTest(world, r!.view, size, ...r!.point, pointer), id).toBe(id);
        if (r!.view !== start) zoomed.push(id);
      }
      if (size === desk) expect(zoomed.length, zoomed.join()).toBeLessThan(20);
    });
  }
  it('gives a lone dot its full target size', () => {
    const v = home(desk, world), [x, y] = toScreen(v, desk, world.byId.get('SC')!.at);
    for (const [dx, dy] of [[11, 0], [-11, 0], [0, 11], [0, -11]]) expect(hitTest(world, v, desk, x + dx, y + dy)).toBe('SC');
    expect(hitTest(world, v, desk, x + REACH.touch - 1, y, 'touch')).toBe('SC');
  });
  it('never lets a dot swallow a neighbour', () => {
    const v = home(desk, world);
    for (const id of ['IT', 'FR', 'ES', 'BE', 'IL', 'MY', 'CH', 'AT']) expect(clickPoint(world, v, desk, id), id).not.toBeNull();
  });
  it('finds nothing in open sea', () => expect(hitTest(world, home(desk, world), desk, ...toScreen(home(desk, world), desk, [230, 300]))).toBeNull());
  it('counts territories as their country', () => {
    const v = home(desk, world), at = (lon: string) => world.shapes.find((s) => s.name === lon)!;
    const g = at('Greenland').box, [x, y] = toScreen(v, desk, [(g[0] + g[2]) / 2, (g[1] + g[3]) / 2]);
    expect(byId[hitTest(world, v, desk, x, y)!].name).toBe('Denmark');
  });
});

describe('flying', () => {
  it('shows a covered country in the top quarter, clear of the top strip', () => {
    for (const size of [desk, phone]) for (const id of ids) {
      const v = frame(id, size, world, true), p = world.byId.get(id)!;
      const [x0, y0] = toScreen(v, size, [p.box[0], p.box[1]]), [x1, y1] = toScreen(v, size, [p.box[2], p.box[3]]);
      expect(y0, id).toBeGreaterThanOrEqual(size.top); expect(y1, id).toBeLessThanOrEqual(Math.max(size.top + 84, size.h * 0.25));
      expect(x0, id).toBeGreaterThan(0); expect(x1, id).toBeLessThan(size.w);
    }
  });
  it('starts and ends exactly, and zooms out on the way across the world', () => {
    const a = frame('SM', desk, world, true), b = frame('FJ', desk, world, true), f = flight(a, b, desk);
    expect(f.at(0).x).toBeCloseTo(a.x, 6); expect(f.at(0).k).toBeCloseTo(a.k, 6); expect(f.at(1)).toEqual(b);
    expect(Math.min(f.at(0.4).k, f.at(0.5).k, f.at(0.6).k)).toBeLessThan(Math.min(a.k, b.k) / 3);
    expect(Math.abs(f.at(0.999).x - b.x)).toBeLessThan(1);
    const still = flight(a, { ...a, k: a.k * 3 }, desk); expect(still.at(1).k).toBeCloseTo(a.k * 3, 6); expect(still.length).toBeGreaterThan(0);
  });
  it('screen and world agree, and the world cannot be lost', () => {
    const v = home(desk, world), [x, y] = toWorld(v, desk, 300, 200), back = toScreen(v, desk, [x, y]);
    expect(back[0]).toBeCloseTo(300, 6); expect(back[1]).toBeCloseTo(200, 6);
    const far = clamp({ x: 9e9, y: -9e9, k: 5 }, desk, world);
    expect(far.x).toBeLessThanOrEqual(WORLD_W); expect(far.y).toBeGreaterThan(-200);
  });
});

describe('the glow', () => {
  const palette = { blank: [10, 10, 10], ramp: [[33, 31, 29], [59, 32, 24], [107, 42, 19], [184, 71, 26], [255, 106, 44], [255, 190, 150]] } as unknown as Palette;
  it('gets brighter with every step up in records', () => {
    let last = -1;
    for (const n of [0, 1, 12, 150, 1_700, 13_000, 90_000, 400_000, 1_000_000, 4_000_000]) {
      const [r, g, b] = heatColor(palette, n, 4_000_000), light = 0.2126 * r + 0.7152 * g + 0.0722 * b;
      expect(light, String(n)).toBeGreaterThan(last); last = light;
    }
    expect(heat(4_000_000, 4_000_000)).toBe(1);
  });
  it('keeps "not counted" apart from "none"', () => expect(heatColor(palette, null, 200)).not.toEqual(heatColor(palette, 0, 200)));
});
