import { useSyncExternalStore } from 'react';
/** The only spring presets. Animate transform and opacity only. All of these can be interrupted. */
export const spring = {
  sleeve: { type: 'spring', stiffness: 260, damping: 26, mass: 0.9 }, // flipping: weight with a slight spring
  lift: { type: 'spring', stiffness: 340, damping: 28, mass: 0.7 },
  sheet: { type: 'spring', stiffness: 300, damping: 34, mass: 1 }, // crates, sheets, panels rising
  snap: { type: 'spring', stiffness: 600, damping: 40 },
} as const;
const q = '(prefers-reduced-motion: reduce)';
const sub = (f: () => void) => { const m = matchMedia(q); m.addEventListener('change', f); return () => m.removeEventListener('change', f); };
/** With reduced motion: no travel, no spin, no spring. Use short opacity fades or nothing. */
export const useCalm = (): boolean => useSyncExternalStore(sub, () => matchMedia(q).matches);
export const isCalm = (): boolean => matchMedia(q).matches;
