import { describe, expect, it, vi } from 'vitest';
import { findSquare } from '@shared/cover';
import { BOX, DEEP, FAN, gapsOf, inCrate, type Grid, pose, pulledSpot, sideTop, slotY, slotZ, wallEnds, wallGrid } from './place';
import { bytesOf, isBlank, random, sides, withSmaller } from './pixels';
import { breakInto } from './print';
import { Riffle, Wheel } from './riffle';

vi.stubGlobal('window', globalThis);
const run = (r: Riffle, seconds: number, dt = 1 / 60): number[] => { const seen: number[] = []; for (let t = 0; t < seconds; t += dt) { r.step(dt); seen.push(r.at); } return seen; };

describe('moving through the crate', () => {
  const at = (i: number, last = 59) => { const r = new Riffle(); r.last = last; r.jump(i); return r; };
  it('goes one further within one frame, and rests on whole sleeves', () => { const r = at(3); r.to(4); r.step(1 / 60); expect(r.at).toBe(4); expect(r.step(1 / 60)).toBe(false); });
  it('riffles to a far one without passing it', () => { const r = at(0), seen = run((r.to(40), r), 1.2); expect(r.at).toBe(40); expect(Math.max(...seen)).toBe(40); for (let i = 1; i < seen.length; i++) expect(seen[i]).toBeGreaterThanOrEqual(seen[i - 1]); expect(seen.filter((x) => x > 0 && x < 40).length).toBeGreaterThan(15); });
  it('leaves out the middle of a very long way', () => { const r = at(0, 2000); r.to(1900); run(r, 1.6); expect(r.at).toBe(1900); });
  it('can be turned round in the middle', () => { const r = at(0); r.to(40); run(r, 0.2); const there = r.at; r.to(2); r.step(1 / 60); expect(r.at).toBeLessThan(there); expect(there - r.at).toBeLessThan(4); run(r, 1); expect(r.at).toBe(2); });
  it('follows the hand, gives a little at the ends, and springs back', () => {
    const r = at(58); r.push(0.4); expect(r.at).toBeCloseTo(58.4); r.push(3); expect(r.at).toBeGreaterThan(59); expect(r.at).toBeLessThan(59.4); expect(r.front).toBe(59); r.release(9); run(r, 1.5); expect(r.at).toBe(59);
  });
  it('comes to rest on a sleeve after a throw, at least one further', () => { for (const [v, dt] of [[3, 1 / 60], [18, 1 / 144], [-25, 1 / 30], [400, 1 / 60]]) { const r = at(30); r.push(0.1 * Math.sign(v)); r.release(v); run(r, 3, dt); expect(Number.isInteger(r.at)).toBe(true); expect((r.at - 30) * Math.sign(v)).toBeGreaterThanOrEqual(1); } });
  it('goes back when a sleeve was only lifted a little', () => { const r = at(5); r.push(0.3); r.release(0); run(r, 1); expect(r.at).toBe(5); });
  it('stays in charge after a throw, until somebody names a sleeve', () => { const r = at(5); r.push(1.2); r.release(6); run(r, 2); expect(r.leads).toBe(true); expect(r.front).toBe(r.at); r.to(1); expect(r.leads).toBe(false); });
  it('lets go by itself when a trackpad falls silent', () => { const r = at(5); r.push(0.7, 'pad'); run(r, 0.5); expect(r.at).toBe(6); expect(r.held).toBe(false); });
});
describe('the wheel', () => {
  const read = (...all: number[]) => { const w = new Wheel(); w.step(1); return all.map((d) => { const r = w.read(d); w.step(0.02); return r; }); };
  it('takes one click for one sleeve, whatever a click is worth in this browser', () => { for (const d of [100, 120, 80, 66.67, 53]) expect(read(d, d, -d, d * 2).map((r) => r.clicks)).toEqual([1, 1, -1, 2]); });
  it('takes a trackpad for a distance', () => { const all = read(4, 18, 52, 90, 61, 20); expect(all.every((r) => r.clicks === 0)).toBe(true); expect(all.reduce((n, r) => n + r.part, 0)).toBeCloseTo(245 / 90); });
});
describe('where things stand', () => {
  it('shows more of every sleeve than of the one behind it, and none stands inside another', () => { for (let u = 1; u < DEEP; u++) { const gap = slotZ(u - 1) - slotZ(u); expect(gap).toBeGreaterThan(0.012); expect(gap).toBeLessThan(slotZ(u - 2) - slotZ(u - 1) + 1e-9); expect(slotY(u)).toBeGreaterThan(slotY(u - 1)); } expect(slotZ(DEEP)).toBeGreaterThan(BOX.back); });
  it('takes a flipped sleeve over the front wall without touching it, down into the gap', () => {
    const o = pose(); let last = 9;
    for (let f = 0; f <= 1.0001; f += 0.02) {
      inCrate(o, 0, f, 1, 0, 1); const top = o.y + Math.cos(o.a) * 0.5; expect(top).toBeLessThan(last + 1e-6); last = top;
      const s = (BOX.front - o.z) / Math.sin(o.a); if (Math.abs(s) < 0.5) expect(o.y + s * Math.cos(o.a)).toBeGreaterThan(BOX.low); // where it crosses the wall it is above it
    }
    for (let q = 0; q < FAN; q++) { inCrate(o, -q, 1, 1, 0, 1); const z = o.z + Math.sin(o.a) * 0.5, y = o.y + Math.cos(o.a) * 0.5; expect(z).toBeLessThan(BOX.front); expect(z).toBeGreaterThan(0); expect(y).toBeGreaterThan(0.15); expect(o.a).toBeGreaterThan(0); }
    inCrate(o, -FAN - 1, 1, 1, 0, 1); expect(o.y + 0.5).toBeLessThan(0); // and in the end it is gone
  });
  it('has side walls that only rise', () => { for (let z = BOX.front; z > BOX.back; z -= 0.05) expect(sideTop(z - 0.05)).toBeGreaterThanOrEqual(sideTop(z)); });
  it('keeps the pulled record right of the words and on the screen', () => {
    const o = { x: 0, y: 0, size: 0 };
    for (const [w, h] of [[1280, 640], [1536, 864], [1920, 1080], [2560, 1080], [1024, 768]]) for (const open of [0, 1]) { pulledSpot(o, w, h, true, open); expect(o.x - o.size / 2).toBeGreaterThan(w * 0.46); expect(o.x + o.size * (open ? 1.034 : 0.5)).toBeLessThan(w - 19); expect(o.y - o.size / 2).toBeGreaterThan(60); }
    for (const [w, h] of [[390, 844], [390, 664], [360, 640]]) for (const open of [0, 1]) { pulledSpot(o, w, h, false, open); expect(o.x - o.size / 2).toBeGreaterThan(0); expect(o.x + o.size * (open ? 1.034 : 0.5)).toBeLessThanOrEqual(w); expect(o.y - o.size / 2).toBeGreaterThan(90); }
  });
  it('keeps a small wall in the middle and lets a large one be moved to both ends', () => { const g = {} as Grid; wallGrid(g, 1536, 864, true); expect(wallEnds(4, g, 1536, 864)).toEqual([0.5, 0.5]); const [lo, hi] = wallEnds(300, g, 1536, 864); expect(lo).toBeGreaterThan(1); expect(hi).toBeLessThan(99); expect(hi - lo).toBeGreaterThan(90); });
});
describe('what is printed', () => {
  it('breaks names into even lines', () => { expect(breakInto('K. Mockup & The Uhuru Drafts Big Band of Accra'.split(' '), 3)).toEqual(['K. Mockup & The', 'Uhuru Drafts Big', 'Band of Accra']); expect(breakInto(['Carmen'], 1)).toEqual(['Carmen']); });
  it('leaves the bands on a disc where the songs end', () => {
    const t = (position: string, duration: string | null) => ({ position, title: '', duration }), gaps = gapsOf([t('A1', '2:00'), t('A2', '6:00'), t('B1', '1:00')], 0.42, false);
    expect(gaps).toHaveLength(1); expect(gaps[0]).toBeCloseTo(0.972 - 0.552 * 0.25); expect(gapsOf(null, 0.42, false)).toHaveLength(4); expect(gapsOf([t('A', null)], 0.6, true)).toEqual([]); expect(gapsOf(Array.from({ length: 30 }, (_, i) => t(`${i + 1}`, null)), 0.42, false)).toHaveLength(14);
  });
});
describe('pixels', () => {
  const flat = (size: number, f: (x: number, y: number) => number) => { const px = new Uint8ClampedArray(size * size * 4); for (let y = 0; y < size; y++) for (let x = 0; x < size; x++) px.set([f(x, y), f(x, y), f(x, y), 255], (y * size + x) * 4); return px; };
  it('averages light, not numbers', () => { const all = withSmaller(flat(16, (x) => (x % 2 ? 255 : 0)), 16); expect(all).toHaveLength(bytesOf(16)); expect(sides(16)).toEqual([16, 8]); expect(all[16 * 16 * 4]).toBeGreaterThan(180); expect(all[16 * 16 * 4]).toBeLessThan(194); });
  it('knows an empty picture from a dark one', () => { const r = random(4); expect(isBlank(flat(100, () => 3), 100, 0, 0, 100)).toBe(true); expect(isBlank(flat(100, (x) => (x > 60 ? 70 : 4)), 100, 0, 0, 100)).toBe(false); expect(isBlank(flat(100, () => r() * 60), 100, 0, 0, 100)).toBe(false); });
  it('does not cut half a sky off a cover', () => { const w = 480, h = 360, px = new Uint8ClampedArray(w * h * 4), r = random(1); for (let y = 45; y < 315; y++) for (let x = 0; x < w; x++) px.fill(x < 110 ? 90 : 60 + r() * 180, (y * w + x) * 4, (y * w + x) * 4 + 3); expect(findSquare(px)).toEqual([105, 45, 270]); });
});
