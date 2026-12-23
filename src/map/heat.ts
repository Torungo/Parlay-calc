/** Record count to color, and the few numbers the legend shows. Colors are mixed from the design tokens only. */
export type Rgb = [number, number, number];
export type Palette = { sea: Rgb; blank: Rgb; zero: Rgb; line: Rgb; hot: Rgb; paper: Rgb; ember: Rgb };

export const hex = (h: string): Rgb => { const n = parseInt(h.trim().replace('#', ''), 16); return [(n >> 16) & 255, (n >> 8) & 255, n & 255]; };
export const mix = (a: Rgb, b: Rgb, t: number): Rgb => [a[0] + (b[0] - a[0]) * t, a[1] + (b[1] - a[1]) * t, a[2] + (b[2] - a[2]) * t];
export const css = (c: Rgb, alpha = 1): string => `rgb(${c.map(Math.round).join(' ')} / ${alpha})`;

export function readPalette(el: Element): Palette {
  const s = getComputedStyle(el), v = (n: string) => hex(s.getPropertyValue(n));
  const zero = v('--ink-3'), hot = v('--sticker'), sea = v('--ink-0');
  return { sea, blank: mix(v('--ink-1'), v('--ink-2'), 0.4), zero, line: v('--line'), hot, paper: v('--paper'), ember: mix(zero, hot, 0.26) };
}

/** 0 for no records, 1 for `max` or more. Log scale, bent so that only the big ones burn. */
export function heat(n: number, max: number): number {
  if (n <= 0) return 0;
  return 0.08 + 0.92 * Math.min(1, Math.log1p(n) / Math.log1p(max)) ** 2.9;
}
/** Below 200 records in the richest country the scale stops stretching, so a rare search does not set the map on fire. */
export const topOf = (counts: Iterable<number | null>): number => { let m = 200; for (const n of counts) if (n != null && n > m) m = n; return m; };

export function heatColor(p: Palette, n: number | null | undefined, max: number): Rgb {
  if (n == null) return p.blank;
  const t = heat(n, max);
  return t < 0.4 ? mix(p.zero, p.ember, t / 0.4) : mix(p.ember, p.hot, (t - 0.4) / 0.6);
}
export function legendSteps(max: number): number[] {
  const top = 10 ** Math.floor(Math.log10(max)), mid = 10 ** Math.max(1, Math.round(Math.log10(top) / 2));
  return mid < top ? [0, mid, top] : [0, top];
}
