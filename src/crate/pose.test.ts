import { describe, expect, it } from 'vitest';
import { pose, topEdge } from './pose';

describe('pose', () => {
  it('has no jump anywhere, so any motion can stop or turn around midway', () => {
    for (let d = -6; d < 20; d += 0.01) {
      const a = pose(d, 0.7), b = pose(d + 0.0001, 0.7);
      for (const k of ['x', 'y', 'z', 'lean', 'roll', 'shade', 'opacity'] as const) expect(Math.abs(a[k] - b[k]), `${k} at ${d}`).toBeLessThan(0.03);
    }
  });
  it('shows a strip of every sleeve behind the one in front of it', () => { for (let d = 0; d < 11; d++) expect(topEdge(pose(d))).toBeGreaterThan(topEdge(pose(d + 1)) + 0.003); });
  it('holds the current sleeve straight and unshaded', () => expect(pose(0, 1)).toMatchObject({ x: 0, roll: 0, shade: 0, opacity: 1 }));
});
