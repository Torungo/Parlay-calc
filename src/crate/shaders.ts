/** How paper, vinyl and smoked glass take the light. All colors in linear light. */
import { GLSL } from '../core/gl';

/** What every material needs to know about the room. */
const ROOM = `uniform vec3 uEye, uLight, uKey, uFill, uRim, uLamp; uniform mat4 uView;
${GLSL.tone}
${GLSL.dither}
${GLSL.hash}
/** A large soft lamp seen in a surface: where the look bounces off to, held against a window over my left shoulder. */
float lampIn(vec3 N, vec3 V, float soft) { vec3 r = mat3(uView) * reflect(-V, N); vec2 q = r.xy / max(r.z, 0.05) - vec2(-0.5, 0.56); q = abs(q) - vec2(0.2, 0.3); return r.z < 0.0 ? 0.0 : (1.0 - smoothstep(-soft, soft, q.x)) * (1.0 - smoothstep(-soft, soft, q.y)); }`;

/** Sleeves, all in one go. Each has its place and size in three rows, and what it shows. */
export const SLEEVE_V = `in vec4 aPos; in vec3 aNor; in vec4 iX, iY, iZ, iPic, iShade, iTone, iMore, iTab;
uniform mat4 uViewProj; uniform float uFlip;
out vec2 vUv; out vec3 vP; out vec3 vN; flat out vec4 vPic, vShade, vTone, vMore; flat out vec4 vTab;
void main() {
  vec3 p = aPos.xyz;
  if (aPos.w > 0.5) { p.x += iTab.w; p.y -= (1.0 - iMore.w) * 0.1; if (iMore.w <= 0.0) p = vec3(0.0); }
  vP = vec3(dot(iX.xyz, p), dot(iY.xyz, p), dot(iZ.xyz, p)) + vec3(iX.w, iY.w, iZ.w);
  vN = vec3(dot(iX.xyz, aNor), dot(iY.xyz, aNor), dot(iZ.xyz, aNor));
  vUv = aPos.xy + 0.5; vPic = iPic; vShade = iShade; vTone = iTone; vMore = iMore; vTab = vec4(iTab.rgb, aPos.w + (abs(aNor.z) < 0.5 ? 2.0 : aNor.z < 0.0 ? 4.0 : 0.0));
  gl_Position = uViewProj * vec4(vP.x, vP.y * uFlip, vP.z, 1.0);
}`;
/** vPic: small picture, how far it has come up, large picture, how much of it. vShade: the top edge of the sleeve in front, as this one sees it, how much it covers, light. vMore: picture of the back, gloss, wear, tab. */
export const sleeveF = (mirror: boolean): string => `in vec2 vUv; in vec3 vP, vN; flat in vec4 vPic, vShade, vTone, vMore, vTab; out vec4 o;
uniform mediump sampler2DArray uSmall, uBig; uniform sampler2D uWear;
${ROOM}
void main() {
  ${mirror ? 'if (vP.y < 0.0) discard;' : ''}
  float side = vTab.w; bool tab = mod(side, 2.0) > 0.5, back = side > 3.5, rim = side > 1.5 && !back;
  vec3 N = normalize(vN), V = normalize(uEye - vP); vec2 uv = vUv;
  // What the sleeve in front leaves open of the room: exact for a board as wide as this one.
  vec2 d = vec2(vShade.x - uv.y, max(vShade.y, 0.004)); float c = d.x * inversesqrt(dot(d, d)), open = mix(1.0, 0.5 - 0.5 * c, vShade.z), shadow = mix(1.0, smoothstep(0.97, 0.45, c), vShade.z);
  vec3 col = vTone.rgb; float shine = 0.0;
  if (tab) { col = vTab.rgb; }
  else if (rim) { col = mix(vec3(0.78, 0.74, 0.67), vTone.rgb, 0.42); open = mix(1.0, max(open, 0.7), vShade.z); }
  else if (back) { vec2 q = vec2(1.0 - uv.x, 1.0 - uv.y); col = vMore.x >= 0.0 ? texture(uBig, vec3(q, vMore.x), -0.5).rgb : mix(vec3(0.62, 0.57, 0.48), vTone.rgb, 0.25); }
  else {
    vec2 q = vec2(uv.x, 1.0 - uv.y);
    if (vPic.y > 0.0) { vec3 t = texture(uSmall, vec3(q, vPic.x), -0.4).rgb; float l = dot(t, vec3(0.3, 0.6, 0.1)); col = mix(col, t, smoothstep(l * 0.5, l * 0.5 + 0.5, vPic.y)); } // the dark parts come first, as on a print in its bath
    if (vPic.w > 0.0) col = mix(col, texture(uBig, vec3(q, vPic.z), -0.5).rgb, vPic.w);
  }
  ${mirror ? '' : `if (!tab && !rim) {
    float k = floor(vTone.a * 8.0); vec2 w = uv; if (mod(k, 2.0) > 0.5) w.x = 1.0 - w.x; if (mod(floor(k * 0.5), 2.0) > 0.5) w.y = 1.0 - w.y; if (k > 3.5) w = w.yx;
    vec4 m = texture(uWear, w); float much = vMore.z;
    col = mix(col, vec3(0.8, 0.76, 0.69), m.r * (0.45 + 0.55 * much)); col = mix(col, col * 0.9 + 0.045, m.g * much); col *= 0.93 + 0.14 * m.b;
    vec2 e = min(uv, 1.0 - uv); float worn = min(e.x, e.y); shine = vMore.y * (0.55 + 0.6 * m.a);
    N = normalize(N + 0.05 * vMore.y * vec3(sin(uv.x * 9.0 + vTone.a * 40.0) * cos(uv.y * 6.0), sin(uv.y * 8.0 + vTone.a * 25.0) * 0.7, 0.0) * (0.5 + m.a));
  }`}
  float nl = dot(N, uLight), key = max(0.0, (nl + 0.18) / 1.18) * shadow, pool = back ? 1.0 : 1.12 - 0.36 * length(uv - vec2(0.26, 0.9));
  vec3 light = uLamp * key * 2.75 * pool + (uFill * (0.14 + 0.16 * max(0.0, dot(N, normalize(vec3(0.8, 0.1, 0.6))))) + 0.1) * open * open;
  light *= smoothstep(-0.02, 0.16, vP.y + 0.05) ;
  col *= light * vShade.w;
  col += uRim * pow(1.0 - max(0.0, dot(N, V)), 4.0) * 0.12 * open * vShade.w;
  ${mirror ? 'col *= 0.9 * exp(-vP.y * 2.4);' : 'if (shine > 0.0) { float f = 0.04 + 0.96 * pow(1.0 - max(0.0, dot(N, V)), 5.0); col += lampIn(N, V, 0.26) * (f * 2.2 + 0.03) * shine * mix(vec3(1.0), uKey, 0.25) * vShade.w; }'}
  o = vec4(dither(toScreen(col)), 1.0);
}`;

/** The disc. It lies in the sleeve's plane; the light stands still while it turns. */
export const DISC_V = `in vec4 aPos; uniform mat4 uViewProj; uniform vec4 uX, uY, uZ; uniform vec2 uAt; uniform float uR; out vec2 vQ; out vec3 vP; flat out float vRim;
void main() { vQ = aPos.xy; vec3 p = vec3(uAt.x + aPos.x * uR, uAt.y + aPos.y * uR, aPos.z * 0.0022); vP = vec3(dot(uX.xyz, p), dot(uY.xyz, p), dot(uZ.xyz, p)) + vec3(uX.w, uY.w, uZ.w); vRim = aPos.w; gl_Position = uViewProj * vec4(vP, 1.0); }`;
export const DISC_F = `in vec2 vQ; in vec3 vP; flat in float vRim; out vec4 o; uniform mediump sampler2DArray uSmall; uniform vec4 uX, uY, uZ; uniform vec2 uAt; uniform float uR, uLabel, uHasLabel, uHole, uDim; uniform vec2 uTurn; uniform vec3 uTone; uniform float uGap[14]; uniform int uGaps;
${ROOM}
float rings(float r, float n) { float x = r * n, i = floor(x), f = x - i; return mix(hash(vec2(i, 7.0)), hash(vec2(i + 1.0, 7.0)), smoothstep(0.0, 1.0, f)); }
void main() {
  float r = length(vQ), px = fwidth(r); vec2 u = vQ / max(r, 1e-4), q = vec2(vQ.x * uTurn.x + vQ.y * uTurn.y, vQ.y * uTurn.x - vQ.x * uTurn.y), uq = q / max(r, 1e-4);
  vec3 X = normalize(vec3(uX.x, uY.x, uZ.x)), Y = normalize(vec3(uX.y, uY.y, uZ.y)), N = normalize(vec3(uX.z, uY.z, uZ.z)), V = normalize(uEye - vP);
  // No record is quite flat: the light sways a little as it turns.
  N = normalize(N + (X * uq.x + Y * uq.y) * 0.014 * r); vec3 T = X * -u.y + Y * u.x, B = X * u.x + Y * u.y;
  float at = vQ.x * uR + uAt.x, inside = smoothstep(0.495, 0.68, at) * 0.85 + 0.15; vec3 col;
  float play = smoothstep(uLabel + 0.075, uLabel + 0.085, r) * (1.0 - smoothstep(0.972, 0.978, r)); // the part with music on it
  float gap = 0.0; for (int i = 0; i < uGaps; i++) gap = max(gap, 1.0 - smoothstep(0.0028, 0.0028 + px * 1.2, abs(r - uGap[i])));
  float fine = mix(0.5, rings(r, 240.0), clamp(1.5 - px * 240.0, 0.0, 1.0)), wide = rings(r, 34.0), song = rings(r, 7.0);
  float beat = hash(floor(vec2(r * 60.0, atan(uq.y, uq.x) * 9.0))) * 0.5; // a little unrest in the grooves that goes round with the disc
  play *= 1.0 - gap;
  vec3 H = normalize(uLight + V); float s = mix(0.045, 0.085 + 0.05 * song, play), h = dot(T, H) / s, streak = exp(-h * h * 0.5) * mix(0.25, 0.55 + 0.45 * fine + 0.25 * wide + 0.12 * beat, play) * smoothstep(0.0, 0.4, dot(N, uLight) + 0.2);
  vec3 L2 = normalize(mat3(transpose(mat3(uView))) * vec3(0.75, 0.35, 0.55)), H2 = normalize(L2 + V); float h2 = dot(T, H2) / (s * 1.15);
  col = vec3(0.0045) + uLamp * 0.5 * streak + uRim * 0.13 * exp(-h2 * h2 * 0.5) * (0.5 + 0.5 * fine) + lampIn(N, V, 0.4) * vec3(0.012);
  col += uLamp * 0.35 * smoothstep(0.988, 0.997, r) * pow(max(0.0, dot(normalize(B + N * 0.6), uLight)), 3.0);
  if (r < uLabel + px) {
    vec3 paper = uTone; if (uHasLabel >= 0.0) paper = texture(uSmall, vec3(q.x / uLabel * 0.5 + 0.5, 0.5 - q.y / uLabel * 0.5, uHasLabel), -0.6).rgb;
    float nl = max(0.0, dot(N, uLight)); paper *= uLamp * (0.35 + 1.75 * nl) * (1.0 - 0.25 * smoothstep(uLabel * 0.96, uLabel, r)); paper += lampIn(N, V, 0.3) * 0.03;
    col = mix(paper, col, smoothstep(uLabel - px, uLabel + px, r)); col = mix(vec3(0.0), col, smoothstep(uHole - px, uHole + px, r));
  }
  if (vRim > 0.5) col = vec3(0.01) + uLamp * 0.25 * max(0.0, dot(normalize(B), uLight));
  o = vec4(dither(toScreen(col * inside * uDim)), 1.0);
}`;

/** Smoked glass: it darkens what is behind it, and the light it catches comes out at its cut edges. */
export const BOX_V = `in vec3 aPos, aNor; in vec2 aEdge; uniform mat4 uViewProj; uniform float uFlip, uDown; out vec3 vP, vN; out vec2 vEdge;
void main() { vP = aPos - vec3(0.0, uDown, 0.0); vN = aNor; vEdge = aEdge; gl_Position = uViewProj * vec4(vP.x, vP.y * uFlip, vP.z, 1.0); }`;
export const BOX_F = `in vec3 vP, vN; in vec2 vEdge; out vec4 o; uniform float uDim, uFlip, uEmpty;
${ROOM}
void main() {
  if (uFlip < 0.0 && vP.y < 0.0) discard;
  vec3 N = normalize(vN), V = normalize(uEye - vP); float nv = max(0.0, abs(dot(N, V))), f = 0.04 + 0.96 * pow(1.0 - nv, 5.0);
  float near = exp(-dot(vP.xz, vP.xz) * 0.9), left = 0.5 - 0.45 * clamp(vP.x / 0.6, -1.0, 1.0); // brighter where the front cover throws its light, and on the lamp's side
  vec3 glow = uKey * (0.35 + 0.9 * near + 0.45 * left);
  float fade = uFlip < 0.0 ? 0.5 * exp(-vP.y * 3.0) : 1.0;
  if (vEdge.x > 0.5) { float up = max(0.0, dot(N, uLight)); vec3 c = (glow * (0.75 + 0.6 * up) + uLamp * up * 0.45) * uDim; o = vec4(dither(toScreen(c)) * fade, fade); return; }
  float leak = 1.0 - vEdge.y; vec3 c = glow * leak * leak * leak * 0.2 + uFill * 0.02 + uRim * f * 0.18; c += lampIn(N, V, 0.5) * 0.02;
  o = vec4(toScreen(c * uDim) * fade, (0.36 + 0.34 * f) * fade);
}`;

/** The dark under things that stand on the ground. */
export const SHADOW_V = `uniform mat4 uViewProj; uniform vec4 uBox; out vec2 vQ; void main() { vec2 p = vec2(gl_VertexID & 1, gl_VertexID >> 1) * 2.0 - 1.0; vQ = p * (uBox.zw + 0.6); gl_Position = uViewProj * vec4(uBox.x + vQ.x, 0.002, uBox.y + vQ.y, 1.0); }`;
export const SHADOW_F = `in vec2 vQ; out vec4 o; uniform vec4 uBox; uniform float uDark;
float over(float x, float half_, float s) { return 0.5 * (tanh((x + half_) / s) - tanh((x - half_) / s)); }
void main() { float a = over(vQ.x, uBox.z, 0.05) * over(vQ.y, uBox.w, 0.05) * 0.55 + over(vQ.x - 0.05, uBox.z, 0.2) * over(vQ.y, uBox.w, 0.2) * 0.4; o = vec4(0.0, 0.0, 0.0, a * uDark); }`;
