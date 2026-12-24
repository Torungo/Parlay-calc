/**
 * Development only. With ?still in the address nothing moves by itself: a script says how much time passes, and sees exactly that moment.
 * The 3D layers and the page's own animations (CSS and element.animate) are moved on together. Also puts the parts within reach as `window.wc`.
 */
import * as kept from '../kept';
import * as records from '../records';
import { mood } from './mood';
import type { Stage } from './stage';
import { dock, events, go, say, useStore } from './store';

export function hold(stage: Stage | null): void {
  let clock = 0;
  const page = (ms: number) => { for (const a of document.getAnimations()) { a.pause(); const end = a.effect?.getComputedTiming().endTime, at = Number(a.currentTime ?? 0) + ms; if (typeof end === 'number' && Number.isFinite(end) && at >= end) a.finish(); else a.currentTime = at; } };
  /** Lets `seconds` pass and draws the last moment. */
  const run = async (seconds: number, draw = true): Promise<void> => {
    for (let left = seconds; left > 1e-6 && stage?.still; ) {
      const slice = Math.min(left, 0.05); left -= slice;
      const n = Math.max(1, Math.round(slice * 60)); for (let i = 0; i < n; i++) stage.update(slice / n, (clock += slice / n));
      page(slice * 1000); await new Promise((r) => { const c = new MessageChannel(); c.port1.onmessage = r; c.port2.postMessage(0); });
    }
    if (draw) stage?.draw();
  };
  Object.assign(window, { wc: { stage, rig: stage?.rig, store: useStore, get: useStore.getState, go, say, events, dock, records, kept, mood, run } });
}
