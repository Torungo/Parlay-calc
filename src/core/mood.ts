/**
 * The light in the room. It takes its colors from what I look at: the country under the pointer, then the cover at the front of the crate.
 * Layers read `key`, `fill` and `rim` (linear light, 0..1). The page gets the same colors as --key, --key-ink and --glow.
 */
import { clamp, damp, vec3, type Vec3 } from './math';

export type Tones = readonly [main: number, second: number, accent: number]; // 0xRRGGBB, of a cover
/** A warm lamp in a dark room, for when nothing has a color of its own. */
export const LAMP: Tones = [0xffb072, 0x3a2a4a, 0xffd9b0];

type LCH = [l: number, c: number, h: number];
const lin = (c: number): number => (c <= 0.04045 ? c / 12.92 : ((c + 0.055) / 1.055) ** 2.4), gam = (c: number): number => (c <= 0.0031308 ? c * 12.92 : 1.055 * c ** (1 / 2.4) - 0.055);
export const rgbOf = (hex: number): [number, number, number] => [(hex >> 16) & 255, (hex >> 8) & 255, hex & 255];
export function toLch(hex: number): LCH {
  const [r, g, b] = rgbOf(hex).map((v) => lin(v / 255));
  const l = Math.cbrt(0.4122214708 * r + 0.5363325363 * g + 0.0514459929 * b), m = Math.cbrt(0.2119034982 * r + 0.6806995451 * g + 0.1073969566 * b), s = Math.cbrt(0.0883024619 * r + 0.2817188376 * g + 0.6299787005 * b);
  const L = 0.2104542553 * l + 0.793617785 * m - 0.0040720468 * s, A = 1.9779984951 * l - 2.428592205 * m + 0.4505937099 * s, B = 0.0259040371 * l + 0.7827717662 * m - 0.808675766 * s;
  return [L, Math.hypot(A, B), Math.atan2(B, A)];
}
/** Back to 0xRRGGBB. Colors a screen cannot show lose strength until it can, and keep their hue. */
export function fromLch([L, C, h]: LCH): number {
  for (let c = C; ; c *= 0.92) {
    const a = c * Math.cos(h), b = c * Math.sin(h), l = (L + 0.3963377774 * a + 0.2158037573 * b) ** 3, m = (L - 0.1055613458 * a - 0.0638541728 * b) ** 3, s = (L - 0.0894841775 * a - 1.291485548 * b) ** 3;
    const v = [4.0767416621 * l - 3.3077115913 * m + 0.2309699292 * s, -1.2684380046 * l + 2.6097574011 * m - 0.3413193965 * s, -0.0041960863 * l - 0.7034186147 * m + 1.707614701 * s];
    if (c < 0.004 || v.every((x) => x >= -0.0005 && x <= 1.0005)) return v.reduce((n, x) => (n << 8) | Math.round(Math.min(1, Math.max(0, gam(Math.max(0, x)))) * 255), 0);
  }
}
export const css = (hex: number): string => `#${hex.toString(16).padStart(6, '0')}`;
/** The same hue, made into a light: bright enough to see by, strong enough to have a color. Grey stays grey. */
export const asLight = (hex: number, l = 0.78, floor = 0.075): number => { const [, c, h] = toLch(hex); return fromLch([l, c < 0.018 ? c : Math.min(0.2, Math.max(c, floor)), h]); };

const between = (a: number, b: number, t: number): number => { const [l, c, h] = toLch(a), [L, C, H] = toLch(b), x = c * Math.cos(h) * (1 - t) + C * Math.cos(H) * t, y = c * Math.sin(h) * (1 - t) + C * Math.sin(H) * t; return fromLch([l + (L - l) * t, Math.hypot(x, y), Math.atan2(y, x)]); };
/** A grey or pale cover has no color to give. Then some of the lamp stays on, or the room would look switched off. 0..0.6 */
const lampFor = (t: Tones): number => 0.6 * clamp((0.095 - Math.max(...t.map((x) => toLch(x)[1]))) / 0.055);

class Mood {
  /** Linear light. key = the main light, fill = the soft light from the other side, rim = the edge light from behind. */
  readonly key: Vec3 = vec3(); readonly fill: Vec3 = vec3(); readonly rim: Vec3 = vec3();
  /** 0..1, how strongly the room is lit in these colors. */
  strength = 0.6;
  private to = { key: vec3(), fill: vec3(), rim: vec3(), strength: 0.6 };
  private last: Tones | null = null;
  constructor() { this.aim(LAMP); for (const k of ['key', 'fill', 'rim'] as const) this[k].set(this.to[k]); }

  aim(tones: Tones | null, strength = 0.75): void {
    const t = tones ?? LAMP; this.to.strength = strength;
    if (t === this.last) return;
    this.last = t;
    const lamp = lampFor(t), key = between(asLight(t[0]), asLight(LAMP[0]), lamp), fill = asLight(t[1], 0.55, 0.05), rim = between(asLight(t[2], 0.86), asLight(LAMP[2], 0.86), lamp);
    for (const [k, hex] of [['key', key], ['fill', fill], ['rim', rim]] as const) this.to[k].set(rgbOf(hex).map((v) => lin(v / 255)));
    if (typeof document !== 'undefined') { const s = document.documentElement.style; s.setProperty('--key', css(key)); s.setProperty('--glow', css(rim)); s.setProperty('--key-ink', css(fromLch([0.18, Math.min(0.05, toLch(key)[1]), toLch(key)[2]]))); }
  }
  update(dt: number): boolean {
    let off = Math.abs(this.strength - this.to.strength); this.strength = damp(this.strength, this.to.strength, 0.22, dt);
    for (const k of ['key', 'fill', 'rim'] as const) for (let i = 0; i < 3; i++) { off += Math.abs(this[k][i] - this.to[k][i]); this[k][i] = damp(this[k][i], this.to[k][i], 0.22, dt); }
    return off > 0.002;
  }
}
export const mood = new Mood();
