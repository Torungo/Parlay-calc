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
 *   b  distance to the nearest border between two countries, 0 on it
 *   a  number of the country, also a little way out on the water, so that the coast has a color on both sides
 */
import { buffer, type Program, programSoon, SCREEN, type GL } from '../core/gl';
import { RAD } from '../core/math';
import type { Land } from './land';
import { COLS, raster, ROWS } from './raster';

const NEAR = 1024;
/** Half the width of the three near maps, in units of the world, and how far they measure, in their own dots. */
const STEPS = [[6.4, 8], [19.2, 8], [57.6, 8]] as const;
export type Near = { map: WebGLTexture; /** east, up and south of its middle, on the unit sphere */ at: Float32Array; /** half its width and the farthest distance it knows, in radii; 0 = not there */ size: Float32Array };

const COMMON = `uniform float uReach;
vec4 pack(float coast, float line, float id) { return vec4(coast * 0.5 + 0.5, 0.0, line, id / 255.0); }`;
/** A box around one piece of a line, large enough for everything that is near it. Works on a flat map: x to the right, y up, `uStretch` makes x true to scale. */
const PIECE_V = `in vec2 aFrom, aTo; in vec2 aSides; uniform vec2 uSize; uniform float uReach; uniform bool uGlobe; flat out vec4 vLine; flat out vec2 vSides; out vec2 vAt;
void main() {
  vec2 a = aFrom, b = aTo; float k = uGlobe ? 1.0 / max(0.04, cos(radians(max(abs(a.y), abs(b.y))))) : 1.0;
  vec2 lo = min(a, b) - uReach * vec2(k, 1.0), hi = max(a, b) + uReach * vec2(k, 1.0), c = vec2(gl_VertexID & 1, gl_VertexID >> 1);
  vAt = mix(lo, hi, c); vLine = vec4(a, b); vSides = aSides;
  gl_Position = vec4(vAt / uSize, 0.0, 1.0);
}`;
const PIECE_F = `${COMMON}
flat in vec4 vLine; flat in vec2 vSides; in vec2 vAt; uniform bool uGlobe; out vec4 o;
void main() {
  vec2 k = vec2(uGlobe ? cos(radians(vAt.y)) : 1.0, 1.0), p = (vAt - vLine.xy) * k, l = (vLine.zw - vLine.xy) * k; float len = length(l), t = dot(p, l) / max(len * len, 1e-20);
  float d = length(p - l * clamp(t, 0.0, 1.0)); if (d > uReach) discard;
  // Where lines meet, several are equally near. The one that points most toward the spot knows which side it is on.
  float beyond = max(max(-t, t - 1.0), 0.0) * len, id = p.x * l.y - p.y * l.x > 0.0 ? vSides.y : vSides.x; d /= uReach;
  gl_FragDepth = (d + 0.02 * beyond / uReach) * 0.9;
  bool coast = min(vSides.x, vSides.y) == 0.0;
  o = pack(id > 0.0 ? d : -d, d, coast ? max(vSides.x, vSides.y) : id);
}`;
/** What lies between the lines: taken from the raster for the world map, from the next coarser map for the near ones. */
const GROUND_F = `${COMMON}
in vec2 vUv, vNdc; uniform sampler2D uFrom; uniform int uKind; uniform float uFromReach, uHalf, uRatio; uniform mat3 uAt; out vec4 o;
void main() {
  if (uKind == 0) { float id = floor(textureLod(uFrom, vUv, 0.0).r * 255.0 + 0.5); o = pack(id > 0.0 ? 1.0 : -1.0, 1.0, id); return; }
  vec2 at = vNdc * uRatio * 0.5 + 0.5;
  if (uKind == 1) { vec2 s = vNdc * uHalf; vec3 m = uAt * vec3(s.x, sqrt(max(0.0, 1.0 - dot(s, s))), -s.y); at = vec2(atan(m.x, m.z) / 6.28318531 + 0.5, asin(clamp(m.y, -1.0, 1.0)) / 3.14159265 + 0.5); }
  vec4 v = textureLod(uFrom, at, 0.0); vec2 n = vec2(textureSize(uFrom, 0)); float id = floor(texelFetch(uFrom, ivec2(clamp(at, 0.0, 0.99999) * n), 0).a * 255.0 + 0.5), k = uFromReach / uReach, coast = (v.r * 2.0 - 1.0) * k;
  o = pack(clamp(coast, -1.0, 1.0), min(v.b * k, 1.0), id);
}`;

type Uniforms = Record<string, WebGLUniformLocation | null>;
/** The two shaders that draw the maps, compiled while the land is still on its way. */
export const drawers = (gl: GL) => [programSoon(gl, PIECE_V, PIECE_F), programSoon(gl, SCREEN, GROUND_F)] as const;
export class Maps {
  readonly world: WebGLTexture; readonly near: Near[];
  /** How far the world map measures, in radii. */
  readonly reach: number;
  /** Country numbers of the whole world, for the pointer. */
  ids: Uint8Array | null = null;
  /** The world map is there. */
  ready = false;
  private work: Generator<void> | null; private width: number;
  private pieces: Program; private ground: Program; private frame: WebGLFramebuffer; private depth: WebGLRenderbuffer; private ends: WebGLBuffer; private sides: WebGLBuffer;
  /** Every point of land.bin on the unit sphere, and for each line a cap that holds all of it: its middle, and how far it reaches as a cosine. */
  private at: Float32Array; private caps: Float32Array;
  private spots = new Float32Array(1 << 17); private who = new Uint8Array(1 << 16);

  constructor(private gl: GL, private land: Land, small: boolean, by: ReturnType<typeof drawers>) {
    this.width = small ? 2048 : 4096; this.reach = (4 * 360) / this.width * RAD; this.at = new Float32Array(land.points.length / 2 * 3); this.caps = new Float32Array(land.left.length * 4);
    this.pieces = by[0].get(); this.ground = by[1].get();
    this.world = this.texture(this.width, this.width / 2, gl.REPEAT); this.near = STEPS.map(() => ({ map: this.texture(NEAR, NEAR, gl.CLAMP_TO_EDGE), at: new Float32Array(9), size: new Float32Array(2) }));
    this.frame = gl.createFramebuffer()!; this.depth = this.measure(NEAR, NEAR, gl.DEPTH_COMPONENT24); this.ends = gl.createBuffer()!; this.sides = gl.createBuffer()!; this.work = this.drawWorld();
  }
  private texture(w: number, h: number, wrap: number): WebGLTexture {
    const { gl } = this, t = gl.createTexture()!; gl.bindTexture(gl.TEXTURE_2D, t); gl.texStorage2D(gl.TEXTURE_2D, 1, gl.RGBA8, w, h);
    for (const [k, v] of [[gl.TEXTURE_MIN_FILTER, gl.LINEAR], [gl.TEXTURE_MAG_FILTER, gl.LINEAR], [gl.TEXTURE_WRAP_S, wrap], [gl.TEXTURE_WRAP_T, gl.CLAMP_TO_EDGE]]) gl.texParameteri(gl.TEXTURE_2D, k, v);
    return t;
  }
  private measure(w: number, h: number, kind: number): WebGLRenderbuffer { const { gl } = this, d = gl.createRenderbuffer()!; gl.bindRenderbuffer(gl.RENDERBUFFER, d); gl.renderbufferStorage(gl.RENDERBUFFER, kind, w, h); return d; }
  get busy(): boolean { return this.work !== null; }
  /** One slice of work per frame, none longer than about two milliseconds, so that nothing stutters. */
  step(all = false): void {
    const { gl } = this;
    do { if (this.work?.next().done) this.work = null; } while (all && this.work);
    gl.colorMask(true, true, true, true); gl.depthMask(true); gl.enable(gl.DEPTH_TEST); gl.enable(gl.CULL_FACE); gl.bindFramebuffer(gl.FRAMEBUFFER, null); gl.activeTexture(gl.TEXTURE0);
  }

  private target(map: WebGLTexture, w: number, h: number, depth: WebGLRenderbuffer): void {
    const { gl } = this; gl.bindFramebuffer(gl.FRAMEBUFFER, this.frame); gl.framebufferTexture2D(gl.FRAMEBUFFER, gl.COLOR_ATTACHMENT0, gl.TEXTURE_2D, map, 0); gl.framebufferRenderbuffer(gl.FRAMEBUFFER, gl.DEPTH_ATTACHMENT, gl.RENDERBUFFER, depth); gl.viewport(0, 0, w, h); gl.disable(gl.CULL_FACE);
  }
  private lay(from: WebGLTexture, kind: 0 | 1 | 2, set: (u: Uniforms) => void): void {
    const { gl, ground: p } = this; p.use(); gl.activeTexture(gl.TEXTURE0); gl.bindTexture(gl.TEXTURE_2D, from); gl.uniform1i(p.u.uFrom, 0); gl.uniform1i(p.u.uKind, kind); set(p.u);
    gl.colorMask(true, true, true, true); gl.depthMask(false); gl.disable(gl.DEPTH_TEST); gl.drawArrays(gl.TRIANGLES, 0, 3);
  }
  /**
   * Coasts and borders each want the nearest of their own kind, the number of the country the nearest of all. So: coasts, then the borders over
   * them where they are nearer, for the number only; then the borders alone. In slices of `many`, with a frame in between.
   */
  private *lines(aim: () => void, ends: WebGLBuffer, sides: WebGLBuffer, coast: number, border: number, many: number): Generator<void> {
    const { gl, pieces: p } = this;
    const put = (b: WebGLBuffer, at: number, n: number, type: number, stride: number, offset: number) => { gl.bindBuffer(gl.ARRAY_BUFFER, b); gl.enableVertexAttribArray(at); gl.vertexAttribPointer(at, n, type, false, stride, offset); gl.vertexAttribDivisor(at, 1); };
    for (const [first, count, r, b, a, fresh] of [[0, coast, true, false, true, true], [coast, border, false, false, true, false], [coast, border, false, true, false, true]] as const) for (let k = 0; k === 0 || k < count; k += many) {
      aim(); p.use(); gl.enable(gl.DEPTH_TEST); gl.depthMask(true); gl.colorMask(r, false, b, a); if (fresh && k === 0) gl.clear(gl.DEPTH_BUFFER_BIT);
      const n = Math.min(many, count - k), at = first + k; if (n <= 0) continue;
      put(ends, p.a.aFrom, 2, gl.FLOAT, 16, at * 16); put(ends, p.a.aTo, 2, gl.FLOAT, 16, at * 16 + 8); put(sides, p.a.aSides, 2, gl.UNSIGNED_BYTE, 2, at * 2); gl.drawArraysInstanced(gl.TRIANGLE_STRIP, 0, 4, n);
      for (const x of [p.a.aFrom, p.a.aTo, p.a.aSides]) { gl.vertexAttribDivisor(x, 0); gl.disableVertexAttribArray(x); }
      yield;
    }
  }

  private *drawWorld(): Generator<void> {
    const { gl, at, caps, land: { points, start, left, right } } = this, w = this.width, h = w / 2, reach = this.reach / RAD;
    this.ids = yield* raster(this.land); yield;
    const from = gl.createTexture()!; gl.bindTexture(gl.TEXTURE_2D, from); gl.pixelStorei(gl.UNPACK_ALIGNMENT, 1); gl.texImage2D(gl.TEXTURE_2D, 0, gl.R8, COLS, ROWS, 0, gl.RED, gl.UNSIGNED_BYTE, this.ids); gl.pixelStorei(gl.UNPACK_ALIGNMENT, 4);
    for (const [k, v] of [[gl.TEXTURE_MIN_FILTER, gl.NEAREST], [gl.TEXTURE_MAG_FILTER, gl.NEAREST]]) gl.texParameteri(gl.TEXTURE_2D, k, v);
    yield;
    // Bends smaller than half a dot do not show, so they are skipped. What lies near the date line is drawn on both sides of it. Coasts first, then borders.
    const least = (360 / w * 0.5) ** 2, most = points.length / 2 + 2048, e = new Float32Array(most * 4), s = new Uint8Array(most * 2), n = [0, 0]; let done = 0;
    const put = (kind: number, x0: number, y0: number, x1: number, y1: number, l: number, r: number) => { const i = n[0] + n[1]++; if (!kind) { n[0]++; n[1]--; } e[4 * i] = x0; e[4 * i + 1] = y0; e[4 * i + 2] = x1; e[4 * i + 3] = y1; s[2 * i] = l; s[2 * i + 1] = r; };
    for (const kind of [0, 1]) for (let i = 0; i < left.length; i++) {
      if ((left[i] && right[i] ? 1 : 0) !== kind) continue; const end = start[i + 1] - 1; let a = start[i]; if ((done += end - a) > 20_000) { done = 0; yield; }
      for (let p = a + 1; p <= end; p++) {
        const x0 = points[2 * a], y0 = points[2 * a + 1], x1 = points[2 * p], y1 = points[2 * p + 1], c = Math.cos(y1 * RAD), dx = (x1 - x0) * c, dy = y1 - y0; if (p < end && dx * dx + dy * dy < least) continue;
        put(kind, x0, y0, x1, y1, left[i], right[i]); a = p; const far = 180 - reach / Math.max(0.04, c), side = x0 > far || x1 > far ? -360 : x0 < -far || x1 < -far ? 360 : 0; if (side) put(kind, x0 + side, y0, x1 + side, y1, left[i], right[i]);
      }
    }
    // For the near maps: the same points on the unit sphere, and a cap around each line.
    for (let i = 0; i < left.length; i++) {
      let x = 0, y = 0, z = 0, c = 1; if ((done += start[i + 1] - start[i]) > 16_000) { done = 0; yield; }
      for (let q = start[i]; q < start[i + 1]; q++) { const l = points[2 * q] * RAD, p = points[2 * q + 1] * RAD, k = Math.cos(p); x += at[3 * q] = k * Math.sin(l); y += at[3 * q + 1] = Math.sin(p); z += at[3 * q + 2] = k * Math.cos(l); }
      const l = Math.hypot(x, y, z) || 1; x /= l; y /= l; z /= l; for (let q = start[i]; q < start[i + 1]; q++) c = Math.min(c, x * at[3 * q] + y * at[3 * q + 1] + z * at[3 * q + 2]);
      caps[4 * i] = x; caps[4 * i + 1] = y; caps[4 * i + 2] = z; caps[4 * i + 3] = Math.acos(Math.max(-1, c - 1e-6));
    }
    const ends = buffer(gl, e.subarray(0, (n[0] + n[1]) * 4)), sides = buffer(gl, s.subarray(0, (n[0] + n[1]) * 2)), depth = this.measure(w, h, gl.DEPTH_COMPONENT16); yield;
    this.target(this.world, w, h, depth); this.lay(from, 0, (u) => gl.uniform1f(u.uReach, reach)); yield;
    yield* this.lines(() => { const { u } = this.pieces; this.target(this.world, w, h, depth); this.pieces.use(); gl.uniform1f(u.uReach, reach); gl.uniform1i(u.uGlobe, 1); gl.uniform2f(u.uSize, 180, 90); }, ends, sides, n[0], n[1], 9000);
    gl.bindFramebuffer(gl.FRAMEBUFFER, this.frame); gl.framebufferRenderbuffer(gl.FRAMEBUFFER, gl.DEPTH_ATTACHMENT, gl.RENDERBUFFER, null); gl.deleteRenderbuffer(depth); gl.deleteTexture(from); gl.deleteBuffer(ends); gl.deleteBuffer(sides);
    this.ready = true;
  }
  /** How far the land of a country reaches from this spot on the unit sphere, as a cosine. What lies on the other side of the world does not count. */
  spread(country: number, x: number, y: number, z: number): number {
    const { caps, land: { left, right } } = this; let most = 0;
    for (let i = 0; i < left.length; i++) if (left[i] === country || right[i] === country) { const a = Math.acos(Math.min(1, x * caps[4 * i] + y * caps[4 * i + 1] + z * caps[4 * i + 2])) + caps[4 * i + 3]; if (a > most && a < 1.25) most = a; }
    return Math.cos(most);
  }

  /** Fine maps around a place on a planet of this radius. The coarsest first, because each starts from the coarser one. Until one is there the picture is drawn from the next coarser. */
  stand(lon: number, lat: number, radius: number): void { this.work = this.drawNear(lon, lat, radius); }
  private *drawNear(lon: number, lat: number, radius: number): Generator<void> {
    const { gl, at, caps, spots: out, who, land: { start, left, right } } = this, l = lon * RAD, p = lat * RAD, cl = Math.cos(l), sl = Math.sin(l), c = Math.cos(p), i = Math.sin(p), m = [cl, 0, -sl, c * sl, i, c * cl, i * sl, -c, i * cl]; // east, up, south
    for (const k of [2, 1, 0]) this.near[k].size[0] = 0;
    for (const k of [2, 1, 0]) {
      const n = this.near[k], [half, dots] = STEPS[k], w = Math.min(half, radius * 0.92), one = (2 * w) / NEAR, wider = this.near[k + 1], reach = one * (wider ? dots : Math.max(8, 1.6 * (2 * Math.PI * radius / this.width) / one)), edge = (w + reach) / radius, most = out.length / 4, view = Math.asin(Math.min(1, edge * 1.4143));
      // Only what can be seen in this map goes to the graphics card: coasts first, then borders.
      let count = 0, coast = 0;
      for (let kind = 0; kind < 2; kind++) {
        for (let line = 0; line < left.length; line++) {
          if ((left[line] && right[line] ? 1 : 0) !== kind || Math.acos(Math.min(1, m[3] * caps[4 * line] + m[4] * caps[4 * line + 1] + m[5] * caps[4 * line + 2])) > view + caps[4 * line + 3]) continue;
          let px = 0, py = 0, was = false;
          for (let q = start[line]; q < start[line + 1]; q++) {
            const X = at[3 * q], Y = at[3 * q + 1], Z = at[3 * q + 2], up = m[3] * X + m[4] * Y + m[5] * Z, x = m[0] * X + m[2] * Z, y = -(m[6] * X + m[7] * Y + m[8] * Z), here = up > 0.02;
            if (here && was && count < most && Math.min(x, px) < edge && Math.max(x, px) > -edge && Math.min(y, py) < edge && Math.max(y, py) > -edge) { const o = 4 * count; out[o] = px; out[o + 1] = py; out[o + 2] = x; out[o + 3] = y; who[2 * count] = left[line]; who[2 * count + 1] = right[line]; count++; }
            px = x; py = y; was = here;
          }
        }
        if (!kind) { coast = count; yield; }
      }
      gl.bindBuffer(gl.ARRAY_BUFFER, this.ends); gl.bufferData(gl.ARRAY_BUFFER, out.subarray(0, Math.max(4, count * 4)), gl.STREAM_DRAW); gl.bindBuffer(gl.ARRAY_BUFFER, this.sides); gl.bufferData(gl.ARRAY_BUFFER, who.subarray(0, Math.max(2, count * 2)), gl.STREAM_DRAW);
      n.at.set(m); const width = w / radius, far = reach / radius;
      this.target(n.map, NEAR, NEAR, this.depth); this.lay(wider?.map ?? this.world, wider ? 2 : 1, (u) => { gl.uniform1f(u.uReach, far); gl.uniform1f(u.uFromReach, wider ? wider.size[1] : this.reach); gl.uniform1f(u.uHalf, width); gl.uniform1f(u.uRatio, wider ? width / wider.size[0] : 1); gl.uniformMatrix3fv(u.uAt, false, n.at); });
      yield;
      yield* this.lines(() => { const { u } = this.pieces; this.target(n.map, NEAR, NEAR, this.depth); this.pieces.use(); gl.uniform1f(u.uReach, far); gl.uniform1i(u.uGlobe, 0); gl.uniform2f(u.uSize, width, width); }, this.ends, this.sides, coast, count - coast, 3000);
      n.size[1] = far; n.size[0] = width;
    }
  }
}
