import { beforeEach, describe, expect, it } from 'vitest';
import { read, write } from './address';
import { multiply, invert, mat4, Spring, turn } from './math';
import { ORBIT, Rig } from './rig';
import { useStore } from './store';

const at = (o: Partial<ReturnType<typeof useStore.getState>>) => ({ ...useStore.getState(), ...o });
describe('the address', () => {
  it('says where I am, and finds back', () => {
    for (const [s, hash] of [
      [{}, ''], [{ view: 'crate', country: 'GH', filters: { genre: 0, decade: 1970 } }, '#ghana/funk-soul/1970s'], [{ filters: { genre: null, decade: 0 } }, '#before-1950'],
      [{ view: 'crate', country: 'CI' }, '#ivory-coast'], [{ view: 'crate', country: 'ST', filters: { genre: 5, decade: 2000 } }, '#sao-tome-and-principe/folk-world-country/2000-on'], [{ view: 'mine', mine: 'x' }, '#your-crates'],
    ] as const) {
      const state = at(s as object); expect(write(state)).toBe(hash);
      const p = read(hash); expect(p.country).toBe(state.country); expect(p.view).toBe(state.view); if (state.view !== 'mine') expect(p.filters).toEqual(state.filters);
    }
    expect(write(at({ view: 'record', country: 'PA', deck: [{ id: 42 }] as never }))).toBe('#panama/r42'); expect(read('#panama/r42')).toMatchObject({ country: 'PA', record: 42, view: 'crate' });
  });
  it('is not confused by nonsense', () => expect(read('#atlantis/<script>/r99999999999999')).toEqual({ view: 'planet', country: null, record: null, filters: { genre: null, decade: null } }));
});
describe('the camera', () => {
  let rig: Rig; beforeEach(() => { rig = new Rig(); rig.aspect = 1.6; rig.update(0); });
  it('knows which place is under a point of the screen', () => {
    rig.now.lon = -80; rig.now.lat = 9; rig.place(); const [lon, lat] = rig.lonLatAt(0, 0)!; expect(lon).toBeCloseTo(-80, 1); expect(lat).toBeCloseTo(9, 1); expect(rig.lonLatAt(0.99, 0.99)).toBeNull();
    const up = rig.lonLatAt(0, 0.4)!; expect(up[1]).toBeGreaterThan(15); expect(rig.lonLatAt(0.2, 0)![0]).toBeGreaterThan(-80); // north is up, east is right
  });
  it('lands in front of the crate, can be sent elsewhere on the way, and gets back', () => {
    const run = (s: number) => { for (let i = 0; i < s * 60; i++) rig.update(1 / 60); };
    void rig.fly({ lon: 100, lat: 20, radius: 60, dist: 3.5, pitch: 17, ty: 0.6, fov: 34 }, 1.5, 1); run(0.7); const half = rig.now.dist; expect(half).toBeLessThan(300);
    void rig.fly({ lon: -60, lat: -10, radius: 60, dist: 3.5, pitch: 17, ty: 0.6, fov: 34 }, 1.5, 1); rig.update(1 / 60); expect(Math.abs(rig.now.dist - half)).toBeLessThan(half * 0.05); run(1.6);
    expect(rig.landed).toBe(1); expect(rig.now.lon).toBeCloseTo(-60); expect(rig.flying).toBe(false);
    void rig.fly({ ...ORBIT, radius: rig.now.radius, dist: ORBIT.dist / ORBIT.radius * rig.now.radius }, 1.3, -1); run(1.5); expect(rig.landed).toBe(0);
  });
});
describe('maths', () => {
  it('turns the short way round', () => { expect(turn(170, -170)).toBe(20); expect(turn(-170, 170)).toBe(-20); });
  it('inverts', () => { const r = new Rig(); r.place(); const i = multiply(mat4(), r.viewProj, invert(mat4(), r.viewProj)); for (let k = 0; k < 16; k++) expect(i[k]).toBeCloseTo(k % 5 ? 0 : 1, 2); });
  it('has springs that settle exactly, whatever the frame rate', () => { for (const dt of [1 / 144, 1 / 60, 1 / 20]) { const s = new Spring(0, 3, 0.7); s.to = 5; let n = 0; while (s.step(dt)) n++; expect(s.x).toBe(5); expect(n * dt).toBeLessThan(3); } });
});
