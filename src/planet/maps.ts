/**
 * Maps the planet is drawn from. They do not hold colors but distances: how far is this spot from the nearest coast, from the nearest border.
 * A picture of a coast gets blurred when I come close, a distance does not: the edge is where it is zero, and that stays sharp. Seams, bevels
 * and light on the water are all read from the same number.
 *
 * One map holds the whole world, for the orbit and the fall. Three more, each three times finer than the last, lie around the place where I
 * land. All are drawn by the graphics card from the lines in land.bin: each piece of a line paints the distance to itself around it, and the
 * depth test keeps the nearest.
 *
 *   r  distance to the coast: 0.5 is the coast, more is land, less is water
 *   g  the same for the outline of the country I stand in (only near)
 *   b  distance to the nearest border between two countries, 0 on it
 *   a  number of the country, also a little way out on the water, so that the coast has a color on both sides
 */
import { buffer, program, SCREEN, type GL } from '../core/gl';
import { RAD } from '../core/math';
import type { Land } from './land';
import { COLS, raster, ROWS } from './raster';

const NEAR = 1024;
/** Half the width of the three near maps, in units of the world, and how far they measure, in their own dots. */
const STEPS = [[6.4, 8], [19.2, 8], [57.6, 20]] as const;
export type Near = { map: WebGLTexture; /** east, up and south of its middle, on the unit sphere */ at: Float32Array; /** half its width and the farthest distance it knows, in radii; 0 = not there */ size: Float32Array };

const COMMON = `uniform float uReach; uniform int uMine;
vec4 pack(float coast, float mine, float line, float id) { return vec4(coast * 0.5 + 0.5, mine * 0.5 + 0.5, line, id / 255.0); }`;
/** A box around one piece of a line, large enough for everything that is near it. Works on a flat map: x to the right, y up, `uStretch` makes x true to scale. */
const PIECE_V = `in vec2 aFrom, aTo; in vec2 aSides; uniform vec2 uSize, uShift; uniform float uReach; uniform bool uGlobe; flat out vec4 vLine; flat out vec2 vSides; out vec2 vAt;
void main() {
  vec2 a = aFrom, b = aTo; float k = uGlobe ? 1.0 / max(0.04, cos(radians(max(abs(a.y), abs(b.y))))) : 1.0;
  vec2 lo = min(a, b) - uReach * vec2(k, 1.0), hi = max(a, b) + uReach * vec2(k, 1.0), c = vec2(gl_VertexID & 1, gl_VertexID >> 1);
  vAt = mix(lo, hi, c); vLine = vec4(a, b); vSides = aSides;
  gl_Position = aSides.x == aSides.y ? vec4(2.0, 2.0, 2.0, 1.0) : vec4((vAt + uShift) / uSize, 0.0, 1.0);
}`;
const PIECE_F = `${COMMON}
flat in vec4 vLine; flat in vec2 vSides; in vec2 vAt; uniform bool uGlobe; uniform int uWhat; out vec4 o;
void main() {
  vec2 k = vec2(uGlobe ? cos(radians(vAt.y)) : 1.0, 1.0), p = (vAt - vLine.xy) * k, l = (vLine.zw - vLine.xy) * k; float len = length(l), t = dot(p, l) / max(len * len, 1e-20);
  float d = length(p - l * clamp(t, 0.0, 1.0)); if (d > uReach) discard;
  // Where lines meet, several are equally near. The one that points most toward the spot knows which side it is on.
  float beyond = max(max(-t, t - 1.0), 0.0) * len, id = p.x * l.y - p.y * l.x > 0.0 ? vSides.y : vSides.x; d /= uReach;
  gl_FragDepth = (d + 0.02 * beyond / uReach) * 0.9;
  bool coast = min(vSides.x, vSides.y) == 0.0;
  o = pack(id > 0.0 ? d : -d, int(id + 0.5) == uMine ? d : -d, d, coast ? max(vSides.x, vSides.y) : id);
}`;
/** What lies between the lines: taken from the raster for the world map, from the next coarser map for the near ones. */
const GROUND_F = `${COMMON}
in vec2 vUv, vNdc; uniform sampler2D uFrom; uniform int uKind; uniform float uFromReach, uHalf, uRatio; uniform mat3 uAt; out vec4 o;
void main() {
  if (uKind == 0) { float id = floor(textureLod(uFrom, vUv, 0.0).r * 255.0 + 0.5); o = pack(id > 0.0 ? 1.0 : -1.0, -1.0, 1.0, id); return; }
  vec2 at = vNdc * uRatio * 0.5 + 0.5;
  if (uKind == 1) { vec2 s = vNdc * uHalf; vec3 m = uAt * vec3(s.x, sqrt(max(0.0, 1.0 - dot(s, s))), -s.y); at = vec2(atan(m.x, m.z) / 6.28318531 + 0.5, asin(clamp(m.y, -1.0, 1.0)) / 3.14159265 + 0.5); }
  vec4 v = textureLod(uFrom, at, 0.0); vec2 n = vec2(textureSize(uFrom, 0)); float id = floor(texelFetch(uFrom, ivec2(clamp(at, 0.0, 0.99999) * n), 0).a * 255.0 + 0.5), k = uFromReach / uReach, coast = (v.r * 2.0 - 1.0) * k;
  o = pack(clamp(coast, -1.0, 1.0), coast > 0.0 && int(id) == uMine ? 1.0 : -1.0, min(v.b * k, 1.0), id);
}`;

export class Maps {
  readonly world: WebGLTexture; readonly near: Near[];
  /** How far the world map measures, in radii. */
  readonly reach: number;
  /** Country numbers of the whole world, for the pointer. */
  ids: Uint8Array | null = null;
  private jobs: (() => void)[] = [];
  private width: number;
  private pieces; private ground; private frame: WebGLFramebuffer; private depth: WebGLRenderbuffer;
  private ends: WebGLBuffer | null = null; private sides: WebGLBuffer | null = null; private nearEnds: WebGLBuffer; private nearSides: WebGLBuffer;
  private at: Float32Array | null = null; // every point of land.bin on the unit sphere
  private spots = new Float32Array(0); private who = new Uint8Array(0);

  constructor(private gl: GL, private land: Land, small: boolean) {
    this.width = small ? 2048 : 4096; this.reach = (4 * 360) / this.width * RAD;
    this.pieces = program(gl, PIECE_V, PIECE_F); this.ground = program(gl, SCREEN, GROUND_F);
    this.world = this.texture(this.width, this.width / 2, gl.REPEAT); this.near = STEPS.map(() => ({ map: this.texture(NEAR, NEAR, gl.CLAMP_TO_EDGE), at: new Float32Array(9), size: new Float32Array(2) }));
    this.frame = gl.createFramebuffer()!; this.depth = gl.createRenderbuffer()!; gl.bindRenderbuffer(gl.RENDERBUFFER, this.depth); gl.renderbufferStorage(gl.RENDERBUFFER, gl.DEPTH_COMPONENT24, NEAR, NEAR);
    this.nearEnds = gl.createBuffer()!; this.nearSides = gl.createBuffer()!;
    this.jobs.push(() => this.drawWorld());
  }
  private texture(w: number, h: number, wrap: number): WebGLTexture {
    const { gl } = this, t = gl.createTexture()!; gl.bindTexture(gl.TEXTURE_2D, t); gl.texStorage2D(gl.TEXTURE_2D, 1, gl.RGBA8, w, h);
    for (const [k, v] of [[gl.TEXTURE_MIN_FILTER, gl.LINEAR], [gl.TEXTURE_MAG_FILTER, gl.LINEAR], [gl.TEXTURE_WRAP_S, wrap], [gl.TEXTURE_WRAP_T, gl.CLAMP_TO_EDGE]]) gl.texParameteri(gl.TEXTURE_2D, k, v);
    return t;
  }
  get busy(): boolean { return this.jobs.length > 0; }
  /** One piece of work per frame, so that nothing stutters. */
  step(all = false): void {
    if (!this.jobs.length) return;
    const { gl } = this; gl.bindFramebuffer(gl.FRAMEBUFFER, this.frame); gl.disable(gl.CULL_FACE); gl.enable(gl.DEPTH_TEST); gl.depthFunc(gl.LEQUAL); gl.depthMask(true);
    do this.jobs.shift()!(); while (all && this.jobs.length);
    gl.colorMask(true, true, true, true); gl.enable(gl.CULL_FACE); gl.bindFramebuffer(gl.FRAMEBUFFER, null); gl.useProgram(null);
  }

  private target(map: WebGLTexture, w: number, h: number, depth: WebGLRenderbuffer): void {
    const { gl } = this; gl.framebufferTexture2D(gl.FRAMEBUFFER, gl.COLOR_ATTACHMENT0, gl.TEXTURE_2D, map, 0); gl.framebufferRenderbuffer(gl.FRAMEBUFFER, gl.DEPTH_ATTACHMENT, gl.RENDERBUFFER, depth); gl.viewport(0, 0, w, h);
  }
  private lay(from: WebGLTexture, kind: 0 | 1 | 2, set: (u: Record<string, WebGLUniformLocation | null>) => void): void {
    const { gl, ground: p } = this; p.use(); gl.activeTexture(gl.TEXTURE0); gl.bindTexture(gl.TEXTURE_2D, from); gl.uniform1i(p.u.uFrom, 0); gl.uniform1i(p.u.uKind, kind); set(p.u);
    gl.colorMask(true, true, true, true); gl.depthMask(false); gl.disable(gl.DEPTH_TEST); gl.drawArrays(gl.TRIANGLES, 0, 3); gl.enable(gl.DEPTH_TEST); gl.depthMask(true);
  }
  /**
   * Coasts and borders each want the nearest of their own kind, the number of the country the nearest of all. So: coasts, then the borders over
   * them where they are nearer, for the number only; then the borders alone; then the outline of the country I stand in.
   */
  private lines(ends: WebGLBuffer, sides: WebGLBuffer, count: { coast: number; border: number; mine: number; from?: number }): void {
    const { gl, pieces: p } = this;
    const put = (b: WebGLBuffer, at: number, n: number, type: number, stride: number, offset: number) => { if (at === undefined) return; gl.bindBuffer(gl.ARRAY_BUFFER, b); gl.enableVertexAttribArray(at); gl.vertexAttribPointer(at, n, type, false, stride, offset); gl.vertexAttribDivisor(at, 1); };
    const run = (first: number, n: number) => { if (!n) return; put(ends, p.a.aFrom, 2, gl.FLOAT, 16, first * 16); put(ends, p.a.aTo, 2, gl.FLOAT, 16, first * 16 + 8); put(sides, p.a.aSides, 2, gl.UNSIGNED_BYTE, 2, first * 2); gl.drawArraysInstanced(gl.TRIANGLE_STRIP, 0, 4, n); };
    const { coast, border, mine } = count;
    gl.clearDepth(1); gl.colorMask(true, false, false, true); gl.clear(gl.DEPTH_BUFFER_BIT); run(0, coast); gl.colorMask(false, false, false, true); run(coast, border);
    gl.colorMask(false, false, true, false); gl.clear(gl.DEPTH_BUFFER_BIT); run(coast, border);
    if (mine) { gl.colorMask(false, true, false, false); gl.clear(gl.DEPTH_BUFFER_BIT); run(coast + border, mine); }
    for (const at of [p.a.aFrom, p.a.aTo, p.a.aSides]) if (at !== undefined) { gl.vertexAttribDivisor(at, 0); gl.disableVertexAttribArray(at); }
  }

  private drawWorld(): void {
    const { gl, land: { points, start, left, right } } = this, w = this.width, h = w / 2, reach = this.reach / RAD;
    this.ids = raster(this.land);
    const from = gl.createTexture()!; gl.bindTexture(gl.TEXTURE_2D, from); gl.pixelStorei(gl.UNPACK_ALIGNMENT, 1); gl.texImage2D(gl.TEXTURE_2D, 0, gl.R8, COLS, ROWS, 0, gl.RED, gl.UNSIGNED_BYTE, this.ids); gl.pixelStorei(gl.UNPACK_ALIGNMENT, 4);
    for (const [k, v] of [[gl.TEXTURE_MIN_FILTER, gl.NEAREST], [gl.TEXTURE_MAG_FILTER, gl.NEAREST]]) gl.texParameteri(gl.TEXTURE_2D, k, v);
    // Bends smaller than half a dot do not show, so they are skipped. What lies near the date line is drawn on both sides of it.
    const least = (360 / w * 0.5) ** 2, ends = [new Float32Array(points.length * 2 + 8192), new Float32Array(points.length * 2 + 8192)], sides = [new Uint8Array(points.length + 1024), new Uint8Array(points.length + 1024)], n = [0, 0];
    const put = (k: 0 | 1, x0: number, y0: number, x1: number, y1: number, l: number, r: number) => { const e = ends[k], i = n[k]++; e[4 * i] = x0; e[4 * i + 1] = y0; e[4 * i + 2] = x1; e[4 * i + 3] = y1; sides[k][2 * i] = l; sides[k][2 * i + 1] = r; };
    for (let i = 0; i < left.length; i++) {
      const k = left[i] && right[i] ? 1 : 0, end = start[i + 1] - 1; let a = start[i];
      for (let p = a + 1; p <= end; p++) {
        const x0 = points[2 * a], y0 = points[2 * a + 1], x1 = points[2 * p], y1 = points[2 * p + 1], dx = (x1 - x0) * Math.cos(y1 * RAD), dy = y1 - y0;
        if (p < end && dx * dx + dy * dy < least) continue;
        put(k, x0, y0, x1, y1, left[i], right[i]); a = p;
        const far = 180 - reach / Math.max(0.04, Math.cos(y1 * RAD)), side = x0 > far || x1 > far ? -360 : x0 < -far || x1 < -far ? 360 : 0; if (side) put(k, x0 + side, y0, x1 + side, y1, left[i], right[i]);
      }
    }
    const e = new Float32Array((n[0] + n[1]) * 4), s = new Uint8Array((n[0] + n[1]) * 2); e.set(ends[0].subarray(0, n[0] * 4)); e.set(ends[1].subarray(0, n[1] * 4), n[0] * 4); s.set(sides[0].subarray(0, n[0] * 2)); s.set(sides[1].subarray(0, n[1] * 2), n[0] * 2);
    this.ends = buffer(gl, e); this.sides = buffer(gl, s);
    const depth = gl.createRenderbuffer()!; gl.bindRenderbuffer(gl.RENDERBUFFER, depth); gl.renderbufferStorage(gl.RENDERBUFFER, gl.DEPTH_COMPONENT16, w, h);
    this.target(this.world, w, h, depth); this.lay(from, 0, (u) => { gl.uniform1f(u.uReach, reach); gl.uniform1i(u.uMine, -1); });
    const { u } = this.pieces; this.pieces.use(); gl.uniform1f(u.uReach, reach); gl.uniform1i(u.uMine, -1); gl.uniform1i(u.uGlobe, 1); gl.uniform2f(u.uSize, 180, 90); gl.uniform2f(u.uShift, 0, 0);
    this.lines(this.ends, this.sides, { coast: n[0], border: n[1], mine: 0 });
    gl.framebufferRenderbuffer(gl.FRAMEBUFFER, gl.DEPTH_ATTACHMENT, gl.RENDERBUFFER, null); gl.deleteRenderbuffer(depth); gl.deleteTexture(from); gl.deleteBuffer(this.ends); gl.deleteBuffer(this.sides); this.ends = this.sides = null;
    // For the near maps: the same points on the unit sphere.
    this.at = new Float32Array(points.length / 2 * 3); for (let i = 0; i < points.length / 2; i++) { const l = points[2 * i] * RAD, p = points[2 * i + 1] * RAD, c = Math.cos(p); this.at[3 * i] = c * Math.sin(l); this.at[3 * i + 1] = Math.sin(p); this.at[3 * i + 2] = c * Math.cos(l); }
  }

  /** Fine maps around a place on a planet of this radius. `mine` is the number of the country, 0 for none. The coarsest first, one per frame. */
  stand(lon: number, lat: number, radius: number, mine: number): void {
    this.jobs = this.jobs.filter((j) => !(j as { near?: true }).near);
    for (const k of [2, 1, 0]) { const job = () => this.drawNear(k, lon, lat, radius, mine); (job as { near?: true }).near = true; this.jobs.push(job); }
  }
  private drawNear(k: number, lon: number, lat: number, radius: number, mine: number): void {
    const { gl, land: { start, left, right }, at } = this; if (!at) return;
    const n = this.near[k], [half, dots] = STEPS[k], w = Math.min(half, radius * 0.92), reach = (dots * 2 * w) / NEAR, l = lon * RAD, p = lat * RAD, cl = Math.cos(l), sl = Math.sin(l), c = Math.cos(p), i = Math.sin(p);
    n.at.set([cl, 0, -sl, c * sl, i, c * cl, i * sl, -c, i * cl]); n.size[0] = w / radius; n.size[1] = reach / radius;
    if (this.spots.length < left.length) { this.spots = new Float32Array(1 << 18); this.who = new Uint8Array(1 << 17); }
    // Only what can be seen in this map goes to the graphics card: coasts first, then borders, then the outline of my country once more.
    const m = n.at, out = this.spots, who = this.who, most = out.length / 4, edge = (w + reach) / radius; let count = 0; const counts = [0, 0, 0];
    for (let kind = 0; kind < 3; kind++) for (let line = 0; line < left.length; line++) {
      const L = left[line], R = right[line], border = L && R; if (kind === 2 ? !mine || (L !== mine && R !== mine) : kind === 1 ? !border : border) continue;
      let px = 0, py = 0, was = false;
      for (let q = start[line]; q < start[line + 1]; q++) {
        const X = at[3 * q], Y = at[3 * q + 1], Z = at[3 * q + 2], up = m[3] * X + m[4] * Y + m[5] * Z, x = m[0] * X + m[1] * Y + m[2] * Z, y = -(m[6] * X + m[7] * Y + m[8] * Z), here = up > 0.02;
        if (here && was && count < most && Math.min(x, px) < edge && Math.max(x, px) > -edge && Math.min(y, py) < edge && Math.max(y, py) > -edge) { const o = 4 * count; out[o] = px; out[o + 1] = py; out[o + 2] = x; out[o + 3] = y; who[2 * count] = L; who[2 * count + 1] = R; count++; counts[kind]++; }
        px = x; py = y; was = here;
      }
    }
    gl.bindBuffer(gl.ARRAY_BUFFER, this.nearEnds); gl.bufferData(gl.ARRAY_BUFFER, out.subarray(0, Math.max(4, count * 4)), gl.STREAM_DRAW); gl.bindBuffer(gl.ARRAY_BUFFER, this.nearSides); gl.bufferData(gl.ARRAY_BUFFER, who.subarray(0, Math.max(2, count * 2)), gl.STREAM_DRAW);
    this.target(n.map, NEAR, NEAR, this.depth); const { size } = n, wider = this.near[k + 1];
    this.lay(wider?.map ?? this.world, wider ? 2 : 1, (u) => { gl.uniform1f(u.uReach, size[1]); gl.uniform1i(u.uMine, mine || -1); gl.uniform1f(u.uFromReach, wider ? wider.size[1] : this.reach); gl.uniform1f(u.uHalf, size[0]); gl.uniform1f(u.uRatio, wider ? size[0] / wider.size[0] : 1); gl.uniformMatrix3fv(u.uAt, false, n.at); });
    const { u } = this.pieces; this.pieces.use(); gl.uniform1f(u.uReach, size[1]); gl.uniform1i(u.uMine, mine || -1); gl.uniform1i(u.uGlobe, 0); gl.uniform2f(u.uSize, size[0], size[0]); gl.uniform2f(u.uShift, 0, 0);
    this.lines(this.nearEnds, this.nearSides, { coast: counts[0], border: counts[1], mine: counts[2] });
  }
}
