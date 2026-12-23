import { describe, expect, it } from 'vitest';
import { crossedEnd, LEAD, nextCheck, PlayClock, validLoop } from './loop';
import { blockedReason } from './youtube';

const loop = { from: 10, to: 14 };
describe('loop', () => {
  it('jumps when the playhead runs over the end', () => {
    expect(crossedEnd(13.9, 13.95, 0.05, loop)).toBe(false);
    expect(crossedEnd(13.95, 14 - LEAD, 0.02, loop)).toBe(true);
    expect(crossedEnd(13.95, 14.01, 0.05, loop)).toBe(true);
  });
  it('still jumps after a slow timer in a hidden tab', () => { expect(crossedEnd(13.5, 14.5, 1, loop)).toBe(true); });
  it('leaves me alone when I click past the end', () => { expect(crossedEnd(12, 60, 0.25, loop)).toBe(false); expect(crossedEnd(60, 60.25, 0.25, loop)).toBe(false); });
  it('works when playback starts before the loop', () => { expect(crossedEnd(5, 5.2, 0.2, loop)).toBe(false); });
  it('ignores loops without a length', () => { expect(validLoop({ from: 4, to: 4 })).toBe(false); expect(validLoop({ from: 5, to: 4 })).toBe(false); expect(validLoop(null)).toBe(false); expect(validLoop(loop)).toBe(true); });
  it('looks every frame near the end and rarely elsewhere', () => {
    expect(nextCheck(10, loop)).toBe(250);
    expect(nextCheck(10, null)).toBe(250);
    expect(nextCheck(13.7, loop)).toBe(16);
    expect(nextCheck(20, loop)).toBe(250);
    for (let t = 10; t < 14; t += 0.01) { const d = nextCheck(t, loop) / 1000; expect(d <= 0.016 || t + d < 14 - LEAD).toBe(true); } // never sleeps through the end
  });
  it('checks sooner at double speed', () => { expect(nextCheck(13.2, loop, 2)).toBeLessThan(nextCheck(13.2, loop, 1)); });
});

describe('play clock', () => {
  it('carries the time on between updates', () => {
    const c = new PlayClock();
    expect(c.read(10, 0, true)).toBe(10);
    expect(c.read(10, 100, true)).toBeCloseTo(10.1);
    expect(c.read(10.25, 250, true)).toBe(10.25);
    expect(c.read(10.25, 350, true, 2)).toBeCloseTo(10.45);
  });
  it('stands still while paused and never runs away', () => {
    const c = new PlayClock();
    c.read(10, 0, true);
    expect(c.read(10, 9000, true)).toBe(11);
    expect(c.read(10, 9100, false)).toBe(10);
    expect(c.read(10, 9200, true)).toBeCloseTo(10.1);
  });
});

describe('YouTube errors', () => {
  it.each([2, 5, 100, 101, 150, 153])('has a plain sentence for %i', (code) => { expect(blockedReason(code)).toMatch(/^[A-Z].+\.$/); expect(blockedReason(code)).not.toMatch(/\berror\b|\d{3}/i); });
  it('says embedding is off the same way for both codes', () => { expect(blockedReason(101)).toBe(blockedReason(150)); });
  it('copes with unknown codes', () => { expect(blockedReason(999)).toBe('YouTube would not play this video here.'); expect(blockedReason(null)).toBe(blockedReason(999)); });
});
