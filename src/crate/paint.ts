/** Draws the crate: sleeves in one call, then the discs, then the glass over them. Knows nothing about records. */
import type { Track } from '@shared/types';
import { buffer, program, type GL, type Program } from '../core/gl';
import type { Stage } from '../core/stage';
import { type Bin, MOST, OUT, type Sleeve, STRIDE } from './bin';
import type { Pictures } from './pictures';
import { BOX } from './place';
import { BOX_F, BOX_V, DISC_F, DISC_V, SHADOW_F, SHADOW_V, SLEEVE_V, sleeveF } from './shaders';
import { boxMesh, discMesh, sleeveMesh } from './shapes';

/** What the disc of a sleeve looks like and how it is turned. */
export type Disc = { of: Sleeve; angle: number; gaps: readonly number[]; /** the songs the gaps were worked out from */ from: readonly Track[] | null | undefined; single: boolean; label: number; hole: number; tone: readonly [number, number, number] };
/** The lamp over my shoulder, nearly white. */
const WARM = [1, 0.965, 0.905] as const;
const NAMES = ['iX', 'iY', 'iZ', 'iPic', 'iShade', 'iTone', 'iMore', 'iTab'] as const;

export class Paint {
  private gl: GL; private sleeves: Program; private mirror: Program; private disc: Program; private box: Program; private shadow: Program;
  private rows: WebGLBuffer; private sleeveVao: WebGLVertexArrayObject; private mirrorVao: WebGLVertexArrayObject; private discVao: WebGLVertexArrayObject; private boxVao: WebGLVertexArrayObject;
  private sleeveN: number; private discN: number; private boxN: number;
  private lamp = new Float32Array(3); private gaps = new Float32Array(14);

  constructor(private stage: Stage, private pictures: Pictures) {
    const gl = this.gl = stage.gl, mesh = sleeveMesh(), round = discMesh(), glass = boxMesh();
    this.sleeves = program(gl, SLEEVE_V, sleeveF(false)); this.mirror = program(gl, SLEEVE_V, sleeveF(true)); this.disc = program(gl, DISC_V, DISC_F); this.box = program(gl, BOX_V, BOX_F); this.shadow = program(gl, SHADOW_V, SHADOW_F);
    this.sleeveN = mesh.length / 7; this.discN = round.length / 4; this.boxN = glass.length / 7;
    const shape = buffer(gl, mesh); this.rows = buffer(gl, MOST * STRIDE * 4, gl.ARRAY_BUFFER, gl.DYNAMIC_DRAW);
    const sleeveVao = (p: Program): WebGLVertexArrayObject => {
      const vao = gl.createVertexArray()!; gl.bindVertexArray(vao); gl.bindBuffer(gl.ARRAY_BUFFER, shape); this.on(p.a.aPos, 4, 28, 0); this.on(p.a.aNor, 3, 28, 16);
      gl.bindBuffer(gl.ARRAY_BUFFER, this.rows); NAMES.forEach((name, i) => { if (p.a[name] !== undefined) { this.on(p.a[name], 4, STRIDE * 4, i * 16); gl.vertexAttribDivisor(p.a[name], 1); } }); return vao;
    };
    this.sleeveVao = sleeveVao(this.sleeves); this.mirrorVao = sleeveVao(this.mirror);
    this.discVao = gl.createVertexArray()!; gl.bindVertexArray(this.discVao); buffer(gl, round); this.on(this.disc.a.aPos, 4, 16, 0);
    this.boxVao = gl.createVertexArray()!; gl.bindVertexArray(this.boxVao); buffer(gl, glass); this.on(this.box.a.aPos, 3, 28, 0); this.on(this.box.a.aNor, 3, 28, 12); this.on(this.box.a.aEdge, 1, 28, 24);
    gl.bindVertexArray(null); gl.bindBuffer(gl.ARRAY_BUFFER, null);
    for (const p of [this.sleeves, this.mirror, this.disc, this.box]) { p.use(); gl.uniform1i(p.u.uSmall, 0); gl.uniform1i(p.u.uBig, 1); gl.uniform1i(p.u.uWear, 2); }
    this.warm();
  }
  /**
   * Draws everything once where nobody sees it. The first time costs the graphics card a tenth of a second, because it clears the shelves and
   * finishes the shaders. That should be while the page still loads, and not when the first crate comes up.
   */
  private warm(): void {
    const { gl } = this, bin = { count: 1, near: 1, box: { x: 1 }, dim: { x: 0 }, front: null } as unknown as Bin, of = { m: new Float32Array(12), disc: { x: 1 }, light: 0, look: { label: { layer: 0 } } } as unknown as Sleeve;
    gl.enable(gl.SCISSOR_TEST); gl.scissor(0, 0, 1, 1); this.under(bin); this.draw(bin, [{ of, angle: 0, gaps: [], from: null, single: false, label: 0.3, hole: 0.02, tone: [0, 0, 0] }]); gl.disable(gl.SCISSOR_TEST);
  }
  private on(at: number, n: number, stride: number, from: number): void { const { gl } = this; gl.enableVertexAttribArray(at); gl.vertexAttribPointer(at, n, gl.FLOAT, false, stride, from); }
  private room(p: Program): void {
    const { gl, stage: { rig, mood } } = this; p.use(); gl.uniformMatrix4fv(p.u.uViewProj, false, rig.viewProj); gl.uniformMatrix4fv(p.u.uView, false, rig.view);
    gl.uniform3fv(p.u.uEye, rig.eye); gl.uniform3fv(p.u.uLight, rig.light); gl.uniform3fv(p.u.uKey, mood.key); gl.uniform3fv(p.u.uFill, mood.fill); gl.uniform3fv(p.u.uRim, mood.rim); gl.uniform3fv(p.u.uLamp, this.lamp);
  }
  private shelves(): void { const { gl, pictures } = this; gl.activeTexture(gl.TEXTURE2); gl.bindTexture(gl.TEXTURE_2D, pictures.wear); gl.activeTexture(gl.TEXTURE1); gl.bindTexture(gl.TEXTURE_2D_ARRAY, pictures.big.tex); gl.activeTexture(gl.TEXTURE0); gl.bindTexture(gl.TEXTURE_2D_ARRAY, pictures.small.tex); }

  /** Once per frame, before anything is drawn: the lamp's color and the sleeves' places. */
  ready(bin: Bin): void {
    const { gl, stage: { mood } } = this, top = Math.max(mood.key[0], mood.key[1], mood.key[2], 1e-3);
    for (let i = 0; i < 3; i++) this.lamp[i] = WARM[i] * 0.86 + (mood.key[i] / top) * 0.14; // nearly white, or no cover would keep its colors
    if (bin.count) { gl.bindBuffer(gl.ARRAY_BUFFER, this.rows); gl.bufferSubData(gl.ARRAY_BUFFER, 0, bin.data, 0, bin.count * STRIDE); gl.bindBuffer(gl.ARRAY_BUFFER, null); }
  }
  /** Upside down, for the polished ground. */
  under(bin: Bin): void {
    const { gl } = this; gl.frontFace(gl.CW);
    if (bin.near) { this.shelves(); this.room(this.mirror); gl.uniform1f(this.mirror.u.uFlip, -1); gl.bindVertexArray(this.mirrorVao); gl.drawArraysInstanced(gl.TRIANGLES, 0, this.sleeveN, bin.near); }
    this.glass(bin, -1); gl.frontFace(gl.CCW); gl.bindVertexArray(null);
  }
  draw(bin: Bin, discs: readonly Disc[]): void {
    const { gl } = this;
    if (bin.box.x > 0.01) {
      const p = this.shadow; p.use(); gl.uniformMatrix4fv(p.u.uViewProj, false, this.stage.rig.viewProj); gl.uniform4f(p.u.uBox, 0, (BOX.front + BOX.back) / 2, BOX.half + BOX.glass, (BOX.front - BOX.back) / 2); gl.uniform1f(p.u.uDark, Math.min(1, bin.box.x));
      gl.enable(gl.BLEND); gl.blendFunc(gl.ZERO, gl.ONE_MINUS_SRC_ALPHA); gl.depthMask(false); gl.disable(gl.CULL_FACE); gl.drawArrays(gl.TRIANGLE_STRIP, 0, 4); gl.enable(gl.CULL_FACE); gl.depthMask(true); gl.disable(gl.BLEND);
    }
    if (bin.count) { this.shelves(); this.room(this.sleeves); gl.uniform1f(this.sleeves.u.uFlip, 1); gl.bindVertexArray(this.sleeveVao); gl.drawArraysInstanced(gl.TRIANGLES, 0, this.sleeveN, bin.count); }
    if (discs.length) {
      const p = this.disc; this.room(p); gl.bindVertexArray(this.discVao); gl.disable(gl.CULL_FACE);
      for (const d of discs) {
        const s = d.of, m = s.m; if (s.disc.x < 0.004) continue; gl.uniform4f(p.u.uX, m[0], m[1], m[2], m[3]); gl.uniform4f(p.u.uY, m[4], m[5], m[6], m[7]); gl.uniform4f(p.u.uZ, m[8], m[9], m[10], m[11]);
        gl.uniform2f(p.u.uAt, s.disc.x * OUT, 0); gl.uniform1f(p.u.uR, 0.479); gl.uniform1f(p.u.uLabel, d.label); gl.uniform1f(p.u.uHole, d.hole); gl.uniform1f(p.u.uHasLabel, s.look.label.layer); gl.uniform1f(p.u.uDim, s.light); gl.uniform3f(p.u.uTone, d.tone[0], d.tone[1], d.tone[2]); gl.uniform2f(p.u.uTurn, Math.cos(d.angle), Math.sin(d.angle));
        this.gaps.set(d.gaps); gl.uniform1i(p.u.uGaps, d.gaps.length); gl.uniform1fv(p.u.uGap, this.gaps); gl.drawArrays(gl.TRIANGLES, 0, this.discN);
      }
      gl.enable(gl.CULL_FACE);
    }
    this.glass(bin, 1); gl.bindVertexArray(null);
  }
  private glass(bin: Bin, flip: 1 | -1): void {
    if (bin.box.x <= 0.01) return; const { gl } = this, p = this.box, s = bin.front; this.shelves(); this.room(p); gl.uniform1f(p.u.uFlip, flip); gl.uniform1f(p.u.uDown, (1 - bin.box.x) * 0.95); gl.uniform1f(p.u.uDim, 1 - 0.8 * bin.dim.x);
    // How much of the front sleeve can be seen in the front wall: nothing while it is on its way, less when others stand in the gap before it.
    const seen = s ? (1 - Math.min(1, s.flip.x * 4)) * (1 - Math.min(1, Math.max(0, s.out.x + s.wall.x) * 4)) * Math.max(0, s.up.x * 4 - 3) * (s.i ? 0.45 : 1) : 0, l = s?.look, t = l?.tones?.[0] ?? 0;
    gl.uniform1f(p.u.uSeen, Math.max(0, seen)); if (s && l) { gl.uniform4f(p.u.uShow, Math.max(0, l.cover.layer), l.cover.layer < 0 ? 0 : s.shown, Math.max(0, l.large.layer), l.large.layer < 0 ? 0 : s.near); gl.uniform3f(p.u.uTone, ((t >> 16 & 255) / 255) ** 2.2, ((t >> 8 & 255) / 255) ** 2.2, ((t & 255) / 255) ** 2.2); }
    gl.enable(gl.BLEND); gl.blendFunc(gl.ONE, gl.ONE_MINUS_SRC_ALPHA); gl.depthMask(false); gl.bindVertexArray(this.boxVao); gl.drawArrays(gl.TRIANGLES, 0, this.boxN); gl.depthMask(true); gl.disable(gl.BLEND);
  }
}
