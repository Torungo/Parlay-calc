/** What the countries look like: their color and brightness, the waves in which these change, and the light they throw on the vinyl. */
import { COUNTRIES } from '@shared/countries';
import type { Filters } from '@shared/types';
import { PLACES } from '../core/director';
import { program, SCREEN, type GL, type Program } from '../core/gl';
import { clamp, RAD, type Vec3 } from '../core/math';
import { fromLch, rgbOf, toLch, type Tones } from '../core/mood';
import { sphere } from '../core/rig';
import * as records from '../records';
import { NOBODY } from './land';
import { GLOW_F } from './shader';

const linear = (c: number): number => (c <= 0.04045 ? c / 12.92 : ((c + 0.055) / 1.055) ** 2.4);
/** Deep, clear glass instead of paint: every color equally light, and stronger than it came. Greys stay warm greys. */
export const glass = (hex: number | null): number => { if (hex === null) return 0xa89a8c; const [, c, h] = toLch(hex); return fromLch([0.68, c < 0.03 ? c : clamp(c * 1.15, 0.1, 0.19), h]); };
/** The room in the light of a country. */
export const tonesOf = (hex: number | null): Tones => { const [l, c, h] = toLch(glass(hex)); return [fromLch([l, c, h]), fromLch([0.42, c * 0.7, h + 0.9]), fromLch([0.86, c * 0.6, h - 0.35])]; };

const W = 256, ROW = W * 4, GLOW = [512, 256] as const;
/** A wave that starts in the middle of the ball reaches every spot on it at the same moment: that is a cross-fade. */
const NOWHERE = [0, 0, 0];
type Wave = { at: number; seconds: number; strength: number };

export class Glass {
  /** Row 0: what is. Rows 1 and 2: what the first and the second wave bring, as color and brightness. Row 3: the middle and the size of each country. Row 4: which way the streaks in it run. */
  private data = new Float32Array(ROW * 5); private waves: Wave[] = [];
  readonly state: WebGLTexture; readonly glow: WebGLTexture;
  /** The same light drawn out along the grooves, for a planet that spins. */
  readonly drawn: WebGLTexture;
  /** Where the waves start (on the planet) and how far they are, as the shaders want it. */
  readonly from = new Float32Array(6); readonly front = new Float32Array([-1, 0, -1, 0]);
  /** Counts up whenever a wave has passed. */
  version = 0;
  private changed = true; private stale = true; private begun = false;
  private soft: Program; private between: WebGLTexture; private frame: WebGLFramebuffer;

  constructor(private gl: GL, private calm: boolean) {
    this.state = gl.createTexture()!; gl.bindTexture(gl.TEXTURE_2D, this.state); gl.texStorage2D(gl.TEXTURE_2D, 1, gl.RGBA32F, W, 5); this.settings(gl.NEAREST);
    this.glow = this.picture(); this.between = this.picture(); this.drawn = this.picture(); this.frame = gl.createFramebuffer()!; this.soft = program(gl, SCREEN, GLOW_F);
    const at = [0, 0, 0]; this.fill(0, null, null);
    COUNTRIES.forEach((c, i) => { const [lon, lat, half] = PLACES[c.id]; sphere(at, lon, lat); this.sheet(i + 1, at, Math.max(half, 2) * RAD); });
    this.sheet(NOBODY, [0, -1, 0], 0.5);
  }
  private sheet(n: number, [x, y, z]: number[], size: number): void {
    const a = n * 2.4, l = Math.hypot(x, z) || 1, e = [z / l, 0, -x / l], u = [y * e[2], z * e[0] - x * e[2], -y * e[0]]; // east and north there
    this.data.set([x, y, z, size], ROW * 3 + n * 4); this.data.set([...e.map((v, i) => v * Math.cos(a) + u[i] * Math.sin(a)), (n * 0.37) % 1], ROW * 4 + n * 4);
  }
  private settings(filter: number): void { const { gl } = this; for (const [k, v] of [[gl.TEXTURE_MIN_FILTER, filter], [gl.TEXTURE_MAG_FILTER, filter], [gl.TEXTURE_WRAP_S, gl.REPEAT], [gl.TEXTURE_WRAP_T, gl.CLAMP_TO_EDGE]]) gl.texParameteri(gl.TEXTURE_2D, k, v); }
  private picture(): WebGLTexture { const { gl } = this, t = gl.createTexture()!; gl.bindTexture(gl.TEXTURE_2D, t); gl.texStorage2D(gl.TEXTURE_2D, 1, gl.RGBA8, ...GLOW); this.settings(gl.LINEAR); return t; }
  private fill(row: number, filters: Filters | null, levels: Float32Array | null): void {
    for (let i = 0; i < COUNTRIES.length; i++) { const rgb = rgbOf(glass(filters && records.hue(COUNTRIES[i].id, filters))), o = ROW * row + (i + 1) * 4; for (let k = 0; k < 3; k++) this.data[o + k] = linear(rgb[k] / 255); this.data[o + 3] = levels ? levels[i] : 0; }
    this.changed = this.stale = true;
  }

  /** New values run over the planet from here. A wave that is still running goes on; a third one lets the first finish at once. */
  send(filters: Filters, from: Vec3, seconds: number, strength: number): void {
    if (this.waves.length === 2) this.land();
    const k = this.waves.length; this.fill(k + 1, filters, records.levels(filters));
    if (!this.begun) { this.begun = true; for (let i = 0; i < ROW; i++) if (i % 4 < 3) this.data[i] = this.data[ROW + i]; } // the first light already has the right color
    this.from.set(this.calm ? NOWHERE : from, k * 3); this.waves.push({ at: 0, seconds, strength: this.calm ? 0 : strength });
  }
  /** The first wave is over: what it brought is what is. */
  private land(): void {
    this.data.copyWithin(0, ROW, ROW * 3); this.waves.shift(); this.from.copyWithin(0, 3); this.changed = this.stale = true; this.version++;
  }
  update(dt: number): boolean {
    for (const w of this.waves) w.at += dt / w.seconds;
    if (this.waves.length && this.waves[0].at >= 1) this.land();
    for (let k = 0; k < 2; k++) { const w = this.waves[k], t = w ? clamp(w.at) : 0; this.front[2 * k] = !w ? -1 : this.calm ? 1 + 0.16 * t : 0.08 + 2.15 * (t * 0.45 + t * t * 0.55); this.front[2 * k + 1] = w ? w.strength * (1 - t * 0.6) : 0; }
    if (this.waves.length) this.stale = true;
    return this.waves.length > 0;
  }
  private was = 0; private low = 0;
  /** Sends what has changed to the graphics card and paints the light again. `up`, `step`, `aside`: the countries that stand out, and how far the others step back. `draw`: how far the planet turns while one looks, in whole turns. */
  paint(world: WebGLTexture | null, up: Int32Array, step: Float32Array, aside: number, draw: number): void {
    const { gl } = this, now = step[0] + 3 * step[1] + 7 * aside;
    if (this.changed) { this.changed = false; gl.bindTexture(gl.TEXTURE_2D, this.state); gl.texSubImage2D(gl.TEXTURE_2D, 0, 0, 0, W, 5, gl.RGBA, gl.FLOAT, this.data); }
    if (now !== this.was || up[0] !== this.low) { this.was = now; this.low = up[0]; this.stale = true; }
    if (!world || (!this.stale && draw === 0)) return;
    const { u } = this.soft; this.soft.use(); gl.disable(gl.DEPTH_TEST); gl.depthMask(false); gl.bindFramebuffer(gl.FRAMEBUFFER, this.frame); gl.viewport(0, 0, GLOW[0], GLOW[1]);
    gl.activeTexture(gl.TEXTURE1); gl.bindTexture(gl.TEXTURE_2D, this.state); gl.uniform1i(u.uState, 1); gl.uniform1i(u.uFromMap, 0); gl.uniform3fv(u.uFrom, this.from); gl.uniform4fv(u.uFront, this.front); gl.uniform2iv(u.uUp, up); gl.uniform2fv(u.uStep, step); gl.uniform1f(u.uAside, aside); gl.uniform1f(u.uDraw, draw); gl.activeTexture(gl.TEXTURE0);
    if (this.stale) { this.stale = false; this.pass(0, world, this.glow); this.pass(1, this.glow, this.between); this.pass(2, this.between, this.glow); }
    if (draw > 0) this.pass(3, this.glow, this.drawn);
    gl.bindFramebuffer(gl.FRAMEBUFFER, null); gl.enable(gl.DEPTH_TEST); gl.depthMask(true);
  }
  private pass(k: number, from: WebGLTexture, to: WebGLTexture): void { const { gl } = this; gl.framebufferTexture2D(gl.FRAMEBUFFER, gl.COLOR_ATTACHMENT0, gl.TEXTURE_2D, to, 0); gl.bindTexture(gl.TEXTURE_2D, from); gl.uniform1i(this.soft.u.uPass, k); gl.drawArrays(gl.TRIANGLES, 0, 3); }
}
