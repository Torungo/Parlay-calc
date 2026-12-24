/** The little that is needed on top of plain WebGL2. */
export type GL = WebGL2RenderingContext;
export type Program = { id: WebGLProgram; use(): void; u: Record<string, WebGLUniformLocation | null>; a: Record<string, number> };

const HEAD = '#version 300 es\nprecision highp float;\nprecision highp int;\nprecision highp sampler2DArray;\n';

/** Compiles a pair of shaders. `u.uName` and `a.aName` hold every uniform and attribute that is in use. Write shaders without the #version line. */
export const program = (gl: GL, vertex: string, fragment: string): Program => programSoon(gl, vertex, fragment).get();
/** The same without waiting for it: the browser compiles beside the page where it can. `ready` says whether it is done, `get` waits if it must. */
export function programSoon(gl: GL, vertex: string, fragment: string): { ready(): boolean; get(): Program } {
  const id = gl.createProgram()!, parts = [[gl.VERTEX_SHADER, vertex], [gl.FRAGMENT_SHADER, fragment]].map(([type, src]) => {
    const s = gl.createShader(type as number)!; gl.shaderSource(s, HEAD + src); gl.compileShader(s); gl.attachShader(id, s); return s;
  });
  gl.linkProgram(id); const beside = gl.getExtension('KHR_parallel_shader_compile'); let made: Program | null = null;
  return {
    ready: () => !!made || !beside || !!gl.getProgramParameter(id, beside.COMPLETION_STATUS_KHR),
    get() {
      if (made) return made;
      if (!gl.getProgramParameter(id, gl.LINK_STATUS) && !gl.isContextLost()) {
        const why = parts.map((s) => gl.getShaderInfoLog(s)).filter(Boolean).join('\n') || gl.getProgramInfoLog(id);
        throw new Error(`Shader: ${why}`);
      }
      parts.forEach((s) => gl.deleteShader(s));
      const u: Program['u'] = {}, a: Program['a'] = {};
      for (let i = 0; i < gl.getProgramParameter(id, gl.ACTIVE_UNIFORMS); i++) { const n = gl.getActiveUniform(id, i)!.name.replace(/\[0\]$/, ''); u[n] = gl.getUniformLocation(id, n); }
      for (let i = 0; i < gl.getProgramParameter(id, gl.ACTIVE_ATTRIBUTES); i++) { const n = gl.getActiveAttrib(id, i)!.name; a[n] = gl.getAttribLocation(id, n); }
      return (made = { id, u, a, use: () => gl.useProgram(id) });
    },
  };
}

export function buffer(gl: GL, data: AllowSharedBufferSource | number, target: number = gl.ARRAY_BUFFER, usage: number = gl.STATIC_DRAW): WebGLBuffer {
  const b = gl.createBuffer()!; gl.bindBuffer(target, b);
  if (typeof data === 'number') gl.bufferData(target, data, usage); else gl.bufferData(target, data, usage);
  return b;
}

/** Three corners that cover the screen. Draw with gl.drawArrays(gl.TRIANGLES, 0, 3) and no buffers bound. `vUv` runs 0..1, `vNdc` -1..1. */
export const SCREEN = `out vec2 vUv; out vec2 vNdc;
void main() { vec2 p = vec2((gl_VertexID << 1) & 2, gl_VertexID & 2); vUv = p; vNdc = p * 2.0 - 1.0; gl_Position = vec4(vNdc, 1.0, 1.0); }`;

/** Functions many shaders share. */
export const GLSL = {
  /** Breaks up the bands that dark gradients show on 8-bit screens. Add to the final color. */
  dither: `float ditherNoise(vec2 p) { return fract(52.9829189 * fract(dot(p, vec2(0.06711056, 0.00583715)))) - 0.5; }
vec3 dither(vec3 c) { return c + ditherNoise(gl_FragCoord.xy) / 255.0; }`,
  /** Colors are mixed and lit in linear light, and written with this. Keeps bright colors colorful instead of clipping them to white. */
  tone: `vec3 toLinear(vec3 c) { return pow(c, vec3(2.2)); }
vec3 toScreen(vec3 c) { c = max(c, 0.0); float m = max(c.r, max(c.g, c.b)); c *= m > 0.0 ? (m * (1.0 + m * 0.22) / (1.0 + m)) / m : 0.0; return pow(c, vec3(1.0 / 2.2)); }`,
  hash: `float hash(vec2 p) { vec3 q = fract(vec3(p.xyx) * 0.1031); q += dot(q, q.yzx + 33.33); return fract((q.x + q.y) * q.z); }`,
};
