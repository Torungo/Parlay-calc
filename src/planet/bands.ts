/** Pictures that are worked out here instead of loaded: the grooves, the clouds in the vinyl, the label. */
import { drawLine, fit } from '../core/fit';
import type { GL } from '../core/gl';

/** The grooves, as one line of dots from the south pole to the north pole: how each strip of the record gives back the light. Being a picture, the graphics card blurs it by itself where it gets too fine to see, so it never flickers. */
const N = 4096;
/** The spaces between the songs, in degrees of latitude, and how wide they are. Above 84 is the label, below it the smooth ring where the needle runs out. */
const GAPS = [[67, 1.1], [54.5, 0.8], [42, 0.9], [28.5, 0.8], [14.5, 1], [1.5, 0.8], [-11, 0.9], [-23.5, 0.8], [-34.5, 1], [-47, 0.8], [-59.5, 0.9], [-72, 0.8]];

export function bands(gl: GL): WebGLTexture {
  let seed = 33; const random = (): number => { seed = (seed * 16807) % 2147483647; return seed / 2147483647; };
  /** Loud and quiet passages: slow changes with quicker ones on top. */
  const wander = (steps: number): Float32Array => { const k = Float32Array.from({ length: steps + 2 }, random); return Float32Array.from({ length: N }, (_, i) => { const x = i / N * steps, j = Math.floor(x), t = x - j, s = t * t * (3 - 2 * t); return k[j] + (k[j + 1] - k[j]) * s; }); };
  const slow = wander(70), quick = wander(320), tilt = wander(46), groove = Float32Array.from({ length: 900 }, random), song = Array.from({ length: GAPS.length + 1 }, () => [random(), random()]);
  const out = new Uint8Array(N * 4);
  for (let i = 0; i < N; i++) {
    const lat = (i + 0.5) / N * 180 - 90, which = GAPS.filter(([at]) => lat < at).length, g = (lat + 90) / 0.21, line = 0.5 + 0.5 * Math.cos((g % 1) * Math.PI * 2);
    let open = 1; for (const [at, wide] of GAPS) open = Math.min(open, Math.max(0, Math.min(1, (Math.abs(lat - at) - wide / 2) * 14))); if (lat > 78) open = Math.max(0, 1 - (lat - 78) * 14);
    const loud = 0.35 + 0.65 * groove[Math.floor(g) % 900];
    out[4 * i] = 255 * Math.min(1, (0.25 + 0.75 * line * loud) * (0.55 + 0.6 * slow[i]) * (0.75 + 0.4 * quick[i]));
    out[4 * i + 1] = 255 * Math.min(1, 0.15 + 0.55 * song[which][0] + 0.3 * quick[i]);
    out[4 * i + 2] = 255 * Math.min(1, Math.max(0, 0.5 + (song[which][1] - 0.5) * 0.8 + (tilt[i] - 0.5) * 0.3));
    out[4 * i + 3] = 255 * (0.05 + 0.95 * open);
  }
  return line(gl, out, gl.RGBA8, gl.RGBA, gl.CLAMP_TO_EDGE);
}
/** The clouds in colored vinyl: how thick it is, from one side to the other. It repeats. */
export function clouds(gl: GL): WebGLTexture {
  let seed = 7; const random = (): number => { seed = (seed * 16807) % 2147483647; return seed / 2147483647; };
  const n = 1024, sum = new Float32Array(n);
  for (const [steps, much] of [[7, 1], [17, 0.55], [37, 0.22]]) { const k = Array.from({ length: steps }, random); for (let i = 0; i < n; i++) { const x = i / n * steps, j = Math.floor(x), t = x - j, s = t * t * (3 - 2 * t); sum[i] += much * (k[j] + (k[(j + 1) % steps] - k[j]) * s); } }
  const lo = Math.min(...sum), hi = Math.max(...sum); return line(gl, Uint8Array.from(sum, (v) => 255 * (v - lo) / (hi - lo)), gl.R8, gl.RED, gl.REPEAT);
}
function line(gl: GL, data: Uint8Array, inside: number, format: number, wrap: number): WebGLTexture {
  const t = gl.createTexture()!; gl.bindTexture(gl.TEXTURE_2D, t); gl.pixelStorei(gl.UNPACK_ALIGNMENT, 1); gl.texImage2D(gl.TEXTURE_2D, 0, inside, format === gl.RED ? data.length : data.length / 4, 1, 0, format, gl.UNSIGNED_BYTE, data); gl.pixelStorei(gl.UNPACK_ALIGNMENT, 4); gl.generateMipmap(gl.TEXTURE_2D);
  for (const [k, v] of [[gl.TEXTURE_MIN_FILTER, gl.LINEAR_MIPMAP_LINEAR], [gl.TEXTURE_MAG_FILTER, gl.LINEAR], [gl.TEXTURE_WRAP_S, wrap], [gl.TEXTURE_WRAP_T, gl.CLAMP_TO_EDGE]]) gl.texParameteri(gl.TEXTURE_2D, k, v);
  return t;
}
/** The paper in the middle of the record. Without `print` it is still blank, because the typeface has not arrived. */
export function label(gl: GL, t: WebGLTexture, print: boolean): void {
  const S = 512, c = document.createElement('canvas'); c.width = c.height = S; const g = c.getContext('2d')!; g.fillStyle = '#efe4cd'; g.fillRect(0, 0, S, S);
  if (print) {
    g.fillStyle = '#17110c'; const wide = 356; for (const [text, y] of [['World', 196], ['Crate', 408]] as const) { const f = fit(text, wide, { max: 150 }); g.save(); g.translate(S / 2, y); g.scale(1, 118 / (f.size * 0.72)); drawLine(g, text, -wide / 2, 0, wide, f); g.restore(); }
    g.strokeStyle = '#17110c'; g.lineWidth = 5; g.beginPath(); g.arc(S / 2, S / 2, 243, 0, 7); g.stroke();
  }
  gl.bindTexture(gl.TEXTURE_2D, t); gl.texImage2D(gl.TEXTURE_2D, 0, gl.SRGB8_ALPHA8, gl.RGBA, gl.UNSIGNED_BYTE, c); gl.generateMipmap(gl.TEXTURE_2D); gl.texParameteri(gl.TEXTURE_2D, gl.TEXTURE_MIN_FILTER, gl.LINEAR_MIPMAP_LINEAR);
}
