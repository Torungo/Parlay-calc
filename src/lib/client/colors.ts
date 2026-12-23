import type { Team } from '../types';

const rgb = (h: string): [number, number, number] => [1, 3, 5].map((i) => parseInt(h.slice(i, i + 2), 16) || 0) as [number, number, number];
const lum = ([r, g, b]: number[]) => {
  const f = (v: number) => { const x = v / 255; return x <= 0.03928 ? x / 12.92 : ((x + 0.055) / 1.055) ** 2.4; };
  return 0.2126 * f(r) + 0.7152 * f(g) + 0.0722 * f(b);
};
const hex = (c: number[]) => '#' + c.map((v) => Math.round(v).toString(16).padStart(2, '0')).join('');
const mix = (c: number[], t: number) => c.map((v) => v + (255 - v) * t);
const dist = (a: number[], b: number[]) => Math.hypot(a[0] - b[0], a[1] - b[1], a[2] - b[2]);

/** A team color that is visible on the navy page: lighten the main one, or use the second when the main one is near black. */
export function visible(t: Pick<Team, 'color' | 'alt'>): string {
  let c: number[] = rgb(t.color);
  if (Math.max(...c) < 40 && Math.max(...rgb(t.alt)) >= 60) c = rgb(t.alt);
  // Brighten first so the hue stays rich; mix in white only once a channel is maxed out.
  for (let i = 0; i < 30 && lum(c) < 0.115; i++) c = Math.max(...c) < 235 ? c.map((v) => Math.min(255, v * 1.09 + 1)) : mix(c, 0.07);
  return hex(c);
}
/** Colors for the two sides of one chart, kept apart when the teams look alike. */
export function pair(home: Pick<Team, 'color' | 'alt'>, away: Pick<Team, 'color' | 'alt'>): { home: string; away: string } {
  const h = visible(home);
  let a = visible(away);
  if (dist(rgb(h), rgb(a)) < 90) {
    const alt = visible({ color: away.alt, alt: away.color });
    a = dist(rgb(h), rgb(alt)) >= 90 ? alt : '#dfe7f7';
  }
  return { home: h, away: a };
}
export const inkOn = (bg: string): string => (lum(rgb(bg)) > 0.3 ? '#050b18' : '#ffffff');
