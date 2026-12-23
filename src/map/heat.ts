/** Record count to color, and the few numbers the legend shows. Every color comes from the design tokens. */
export type Rgb = [number, number, number];
/** `ramp` runs from no records to the most of any country: ash, ember, fire, and a pale core for the very hottest. */
export type Palette = { sea: Rgb; blank: Rgb; zero: Rgb; line: Rgb; hot: Rgb; paper: Rgb; ramp: Rgb[] };

export const hex = (h: string): Rgb => { const n = parseInt(h.trim().replace('#', ''), 16); return [(n >> 16) & 255, (n >> 8) & 255, n & 255]; };
export const mix = (a: Rgb, b: Rgb, t: number): Rgb => [a[0] + (b[0] - a[0]) * t, a[1] + (b[1] - a[1]) * t, a[2] + (b[2] - a[2]) * t];
export const css = (c: Rgb, alpha = 1): string => `rgb(${c.map(Math.round).join(' ')} / ${alpha})`;

export function readPalette(el: Element): Palette {
  const s = getComputedStyle(el), v = (n: string) => hex(s.getPropertyValue(n));
  const ramp = [0, 1, 2, 3, 4, 5].map((i) => v(`--heat-${i}`));
  return { sea: v('--ink-0'), blank: mix(v('--ink-1'), v('--ink-2'), 0.4), zero: ramp[0], line: v('--line'), hot: v('--sticker'), paper: v('--paper'), ramp };
}

/** 0 for no records, 1 for `max` or more. Log scale, bent so that only the big ones burn. */
export function heat(n: number, max: number): number {
  if (n <= 0) return 0;
  return 0.08 + 0.92 * Math.min(1, Math.log1p(n) / Math.log1p(max)) ** 3.5;
}
/** Below 200 records in the richest country the scale stops stretching, so a rare search does not set the map on fire. */
export const topOf = (counts: Iterable<number | null>): number => { let m = 200; for (const n of counts) if (n != null && n > m) m = n; return m; };

const AT = [0, 0.09, 0.3, 0.56, 0.84, 1]; // where each color of the ramp sits
export function heatColor(p: Palette, n: number | null | undefined, max: number): Rgb {
  if (n == null) return p.blank;
  const t = heat(n, max);
  let i = 1;
  while (i < AT.length - 1 && t > AT[i]) i++;
  return mix(p.ramp[i - 1], p.ramp[i], (t - AT[i - 1]) / (AT[i] - AT[i - 1]));
}
export function legendSteps(max: number): number[] {
  const top = 10 ** Math.floor(Math.log10(max)), mid = 10 ** Math.max(1, Math.round(Math.log10(top) / 2));
  return mid < top ? [0, mid, top] : [0, top];
}
