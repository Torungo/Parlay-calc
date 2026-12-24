/** Small, allocation-free maths. Matrices are column-major Float32Arrays, as WebGL wants them. */
export type Vec3 = Float32Array;
export type Mat4 = Float32Array;
export const TAU = Math.PI * 2, RAD = Math.PI / 180;

export const vec3 = (x = 0, y = 0, z = 0): Vec3 => new Float32Array([x, y, z]);
export const mat4 = (): Mat4 => { const m = new Float32Array(16); m[0] = m[5] = m[10] = m[15] = 1; return m; };
export const set3 = (o: Vec3, x: number, y: number, z: number): Vec3 => { o[0] = x; o[1] = y; o[2] = z; return o; };
export const dot = (a: Vec3, b: Vec3): number => a[0] * b[0] + a[1] * b[1] + a[2] * b[2];
export const normalize = (o: Vec3): Vec3 => { const l = Math.hypot(o[0], o[1], o[2]) || 1; o[0] /= l; o[1] /= l; o[2] /= l; return o; };
export const cross = (o: Vec3, a: Vec3, b: Vec3): Vec3 => set3(o, a[1] * b[2] - a[2] * b[1], a[2] * b[0] - a[0] * b[2], a[0] * b[1] - a[1] * b[0]);

export const clamp = (x: number, lo = 0, hi = 1): number => (x < lo ? lo : x > hi ? hi : x);
export const lerp = (a: number, b: number, t: number): number => a + (b - a) * t;
/** In equal ratios instead of equal steps. For distances and sizes. */
export const lerpLog = (a: number, b: number, t: number): number => Math.exp(lerp(Math.log(a), Math.log(b), t));
export const smooth = (lo: number, hi: number, x: number): number => { const t = clamp((x - lo) / (hi - lo)); return t * t * (3 - 2 * t); };
/** Moves toward the target by half every `half` seconds, whatever the frame rate. */
export const damp = (x: number, to: number, half: number, dt: number): number => to + (x - to) * Math.exp(-0.6931 * dt / half);
/** The shorter way round, in degrees. */
export const turn = (from: number, to: number): number => ((((to - from) % 360) + 540) % 360) - 180;

export const ease = {
  out: (t: number): number => 1 - (1 - t) ** 3,
  outQuint: (t: number): number => 1 - (1 - t) ** 5,
  inOut: (t: number): number => (t < 0.5 ? 4 * t ** 3 : 1 - (-2 * t + 2) ** 3 / 2),
  /** Off at once, and a long soft arrival. For the camera. */
  sail: (t: number): number => (t < 0.4 ? 3.125 * t * t : 1 - 2.3148148 * (1 - t) ** 3),
  outBack: (t: number, k = 1.4): number => 1 + (k + 1) * (t - 1) ** 3 + k * (t - 1) ** 2,
};

/** A spring with weight. `freq` = swings per second, `damping` 1 = settles without swinging past. Can be pushed anywhere at any time. */
export class Spring {
  v = 0;
  to: number;
  constructor(public x: number, public freq = 3, public damping = 1) { this.to = x; }
  /** Returns true while it still moves. */
  step(dt: number): boolean {
    // Exact for damping 1, and stable at any step for the rest (implicit Euler, two halves).
    const w = this.freq * TAU, n = dt > 0.02 ? 2 : 1, h = dt / n;
    for (let i = 0; i < n; i++) {
      const f = 1 + 2 * h * this.damping * w, a = w * w, ha = h * a, hha = h * ha, d = 1 / (f + hha);
      const x = (f * this.x + h * this.v + hha * this.to) * d;
      this.v = (this.v + ha * (this.to - this.x)) * d; this.x = x;
    }
    if (Math.abs(this.v) < 1e-4 && Math.abs(this.to - this.x) < 1e-4) { this.x = this.to; this.v = 0; return false; }
    return true;
  }
  jump(x: number): void { this.x = this.to = x; this.v = 0; }
  get still(): boolean { return this.x === this.to && this.v === 0; }
}

export function multiply(o: Mat4, a: Mat4, b: Mat4): Mat4 {
  for (let c = 0; c < 4; c++) {
    const x = b[c * 4], y = b[c * 4 + 1], z = b[c * 4 + 2], w = b[c * 4 + 3];
    for (let r = 0; r < 4; r++) TMP[c * 4 + r] = a[r] * x + a[4 + r] * y + a[8 + r] * z + a[12 + r] * w;
  }
  o.set(TMP); return o;
}
const TMP = new Float32Array(16);

/** `shiftX`, `shiftY` move the whole picture, in half screens, without turning the camera. */
export function perspective(o: Mat4, fovY: number, aspect: number, near: number, far: number, shiftX = 0, shiftY = 0): Mat4 {
  const f = 1 / Math.tan(fovY / 2); o.fill(0);
  o[0] = f / aspect; o[5] = f; o[8] = -shiftX; o[9] = -shiftY; o[10] = (far + near) / (near - far); o[11] = -1; o[14] = (2 * far * near) / (near - far);
  return o;
}
export function lookAt(o: Mat4, eye: Vec3, target: Vec3, up: Vec3): Mat4 {
  const z = normalize(set3(Z, eye[0] - target[0], eye[1] - target[1], eye[2] - target[2])), x = normalize(cross(X, up, z)), y = cross(Y, z, x);
  o[0] = x[0]; o[1] = y[0]; o[2] = z[0]; o[3] = 0; o[4] = x[1]; o[5] = y[1]; o[6] = z[1]; o[7] = 0; o[8] = x[2]; o[9] = y[2]; o[10] = z[2]; o[11] = 0;
  o[12] = -dot(x, eye); o[13] = -dot(y, eye); o[14] = -dot(z, eye); o[15] = 1;
  return o;
}
const X = vec3(), Y = vec3(), Z = vec3();

export function invert(o: Mat4, m: Mat4): Mat4 {
  const [a00, a01, a02, a03, a10, a11, a12, a13, a20, a21, a22, a23, a30, a31, a32, a33] = m;
  const b00 = a00 * a11 - a01 * a10, b01 = a00 * a12 - a02 * a10, b02 = a00 * a13 - a03 * a10, b03 = a01 * a12 - a02 * a11, b04 = a01 * a13 - a03 * a11, b05 = a02 * a13 - a03 * a12;
  const b06 = a20 * a31 - a21 * a30, b07 = a20 * a32 - a22 * a30, b08 = a20 * a33 - a23 * a30, b09 = a21 * a32 - a22 * a31, b10 = a21 * a33 - a23 * a31, b11 = a22 * a33 - a23 * a32;
  const d = 1 / (b00 * b11 - b01 * b10 + b02 * b09 + b03 * b08 - b04 * b07 + b05 * b06);
  o[0] = (a11 * b11 - a12 * b10 + a13 * b09) * d; o[1] = (a02 * b10 - a01 * b11 - a03 * b09) * d; o[2] = (a31 * b05 - a32 * b04 + a33 * b03) * d; o[3] = (a22 * b04 - a21 * b05 - a23 * b03) * d;
  o[4] = (a12 * b08 - a10 * b11 - a13 * b07) * d; o[5] = (a00 * b11 - a02 * b08 + a03 * b07) * d; o[6] = (a32 * b02 - a30 * b05 - a33 * b01) * d; o[7] = (a20 * b05 - a22 * b02 + a23 * b01) * d;
  o[8] = (a10 * b10 - a11 * b08 + a13 * b06) * d; o[9] = (a01 * b08 - a00 * b10 - a03 * b06) * d; o[10] = (a30 * b04 - a31 * b02 + a33 * b00) * d; o[11] = (a21 * b02 - a20 * b04 - a23 * b00) * d;
  o[12] = (a11 * b07 - a10 * b09 - a12 * b06) * d; o[13] = (a00 * b09 - a01 * b07 + a02 * b06) * d; o[14] = (a31 * b01 - a30 * b03 - a32 * b00) * d; o[15] = (a20 * b03 - a21 * b01 + a22 * b00) * d;
  return o;
}
/** A point through a matrix, divided by w. */
export function project(o: Vec3, m: Mat4, x: number, y: number, z: number): Vec3 {
  const w = m[3] * x + m[7] * y + m[11] * z + m[15] || 1e-9;
  return set3(o, (m[0] * x + m[4] * y + m[8] * z + m[12]) / w, (m[1] * x + m[5] * y + m[9] * z + m[13]) / w, (m[2] * x + m[6] * y + m[10] * z + m[14]) / w);
}
