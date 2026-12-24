/** The planet's shaders. One draws everything: the ball, the grooves, the land, the horizon. The other one the small beads for countries nobody could hit. */
import { GLSL } from '../core/gl';

/**
 * A round net around the spot under the camera, out to the horizon and a little past it. The picture itself is worked out per pixel from the
 * exact ball, so the net only has to cover it and to give the depth.
 */
export const BALL_V = `in vec2 aAt; uniform mat4 uViewProj; uniform vec3 uEye; uniform float uR, uSkirt; out vec3 vRay;
void main() {
  vec3 e = uEye + vec3(0.0, uR, 0.0), a = normalize(e), u = normalize(cross(vec3(0.0, 0.0, 1.0), a)), w = cross(a, u); float far = acos(min(1.0, uR / length(e))), r = min(aAt.x, 1.0), s = far * r * r * r, c = aAt.y * 6.2831853;
  vec3 n = cos(s) * a + sin(s) * (cos(c) * u + sin(c) * w), p = n * uR - vec3(0.0, uR, 0.0);
  if (aAt.x > 1.0) p += n * length(p - uEye) * uSkirt; // past the horizon: the dark above it
  vRay = p - uEye; gl_Position = uViewProj * vec4(p, 1.0); if (aAt.x > 1.0) gl_Position.z = gl_Position.w * 0.999999;
}`;

const STATE = `uniform sampler2D uState; uniform vec3 uFrom[2]; uniform vec4 uFront; // for each wave: how far it has come, and how strong it is
/** Color and brightness of a country, here and now: a wave of new values may just be passing. \`crest\` is the wave itself. */
vec4 lit(int id, vec3 m, out float crest) {
  vec4 a = texelFetch(uState, ivec2(id, 0), 0); crest = 0.0;
  if (uFront.x >= 0.0) { float c = length(m - uFrom[0]); a = mix(a, texelFetch(uState, ivec2(id, 1), 0), smoothstep(uFront.x, uFront.x - 0.16, c)); crest += uFront.y * exp(-pow((c - uFront.x + 0.1) * 9.0, 2.0)); }
  if (uFront.z >= 0.0) { float c = length(m - uFrom[1]); a = mix(a, texelFetch(uState, ivec2(id, 2), 0), smoothstep(uFront.z, uFront.z - 0.16, c)); crest += uFront.w * exp(-pow((c - uFront.z + 0.1) * 9.0, 2.0)); }
  return a;
}
/** How strong the light behind a country is. Most stay deep and quiet, a few burn. */
float power(float level) { float l = level * level; return step(0.01, level) * 0.018 + l * l * level * 1.25; }`;

/**
 * The whole world small and soft. rgb: the colored light that seeps from the countries into the black vinyl next to them, as square roots, so that
 * the dark tones have enough steps. a: how deep inside a country this is, 0 at its border and 1 in the middle of a large one.
 */
export const GLOW_F = `${STATE}
in vec2 vUv; uniform sampler2D uFromMap; uniform int uPass; out vec4 o;
void main() {
  float lat = (vUv.y - 0.5) * 3.14159265, lon = (vUv.x - 0.5) * 6.2831853, all = 0.0; vec4 sum = vec4(0.0);
  if (uPass == 0) {
    vec2 dot1 = 1.0 / vec2(512.0, 256.0); vec3 m = vec3(cos(lat) * sin(lon), sin(lat), cos(lat) * cos(lon));
    for (int k = 0; k < 4; k++) { vec2 at = vUv + dot1 * (vec2(k & 1, k >> 1) - 0.5) * 0.5; vec4 w = textureLod(uFromMap, at, 0.0); int id = int(texelFetch(uFromMap, ivec2(at * vec2(textureSize(uFromMap, 0))), 0).a * 255.0 + 0.5); float c; if (w.r > 0.5 && id > 0) { vec4 s = lit(id, m, c); sum += vec4(s.rgb * s.rgb * (power(s.a) + c * step(0.01, s.a)), min(w.r * 2.0 - 1.0, w.b)); } }
    o = vec4(sqrt(sum.rgb / 4.0), sum.a / 4.0); return;
  }
  vec2 way = uPass == 1 ? vec2(1.0 / 512.0 / max(0.12, cos(lat)), 0.0) : vec2(0.0, 1.0 / 256.0);
  for (int k = -8; k <= 8; k++) { float w = exp(-abs(float(k)) * 0.42); vec4 c = textureLod(uFromMap, vUv + way * float(k), 0.0); sum += w * vec4(c.rgb * c.rgb, c.a); all += w; }
  o = vec4(sqrt(sum.rgb / all), sum.a / all);
}`;

/**
 * The planet is one pressing: black vinyl, and where there is land the vinyl is colored and lets light through. So there is one surface with one
 * set of grooves, and the lamp runs over sea and land alike. The color is only ever light that comes from behind.
 */
export const BALL_F = `${STATE} ${GLSL.dither} ${GLSL.tone}
in vec3 vRay; out vec4 o;
uniform sampler2D uWorld, uNear0, uNear1, uNear2, uGlow, uBands, uGrain;
uniform mat3 uTurn, uAt0, uAt1, uAt2; uniform vec2 uSize0, uSize1, uSize2; uniform float uReach;
uniform vec3 uEye, uLight, uBack, uKey, uFill, uRim; uniform float uR, uC, uLimb, uPix, uLanded, uStrength, uLand, uStep, uMirror, uDisc; uniform int uMine, uUp; uniform vec4 uGroove;
const float PI = 3.14159265;
float sq(float x) { return x * x; }

struct Spot { float coast, mine, line; int id; }; // distances in radii
void near(sampler2D map, mat3 at, vec2 size, vec3 m, inout Spot s) {
  if (size.x == 0.0) return;
  vec3 q = m * at; if (q.y < 0.0 || max(abs(q.x), abs(q.z)) > size.x * 0.98) return;
  vec2 uv = vec2(q.x, -q.z) / size.x * 0.5 + 0.5; vec4 v = textureLod(map, uv, 0.0);
  s = Spot((v.r * 2.0 - 1.0) * size.y, (v.g * 2.0 - 1.0) * size.y, v.b * size.y, int(texelFetch(map, ivec2(uv * 1024.0), 0).a * 255.0 + 0.5));
}

/** Which way the grooves throw a light: x across the bright line they make, y along it. */
vec2 across(vec3 l, vec3 v, vec3 n, vec3 e, vec3 up, float skew) { vec3 h = normalize(l + v); return vec2(dot(e, h) + skew * dot(up, h), dot(up, h) / max(dot(n, h), 0.05)); }

vec3 sky(float limb) { // above the horizon: black, with a breath of the room's color on the horizon itself
  limb = min(limb, 0.0); return (uKey * uStrength * 0.004 * exp(limb * 0.03) + uRim * 0.30 * exp(limb * 1.2)) * uLanded;
}

void main() {
  vec3 d = normalize(vRay); float b = dot(uEye, d) + uR * d.y, q = b * b - uC, limb = q * uLimb; // pixels inside the edge of the ball
  if (limb < -1.0) { o = vec4(dither(toScreen(sky(limb))), 1.0); return; }
  float t = uC / (sqrt(max(q, 0.0)) - b); vec3 p = uEye + d * t, n = normalize(vec3(p.x, p.y + uR, p.z)), v = -d, m = n * uTurn;
  float nv = max(dot(n, v), 0.0), px = t * uPix / uR, lat = asin(clamp(m.y, -1.0, 1.0)), lon = atan(m.x, m.z), r = length(p.xz);
  vec3 e = uTurn * normalize(vec3(m.z, 0.0, -m.x)), up = cross(n, e); float nl = dot(n, uLight);

  // ---- What is here
  vec2 uv = vec2(lon / (2.0 * PI) + 0.5, lat / PI + 0.5); vec4 w = textureLod(uWorld, uv, 0.0), band = texture(uBands, vec2(uv.y, 0.5)), world = textureLod(uGlow, uv, 0.0);
  Spot s = Spot((w.r * 2.0 - 1.0) * uReach, -uReach, w.b * uReach, int(texelFetch(uWorld, ivec2(uv * vec2(textureSize(uWorld, 0))), 0).a * 255.0 + 0.5));
  near(uNear2, uAt2, uSize2, m, s); near(uNear1, uAt1, uSize1, m, s); near(uNear0, uAt0, uSize0, m, s);
  if (uLand == 0.0) s = Spot(-uReach, -uReach, uReach, 0);
  if (uDisc > 0.0 && r < uDisc * 1.5 && p.y > -uDisc) { float ring = (uDisc - r) / uR; if (ring > 0.0) { s.id = uMine; s.line = ring; s.coast = max(s.coast, ring); } else s.line = min(s.line, -ring); s.mine = max(s.mine, ring); }
  float edge = min(abs(s.coast), s.line), most = 1.2 * px / max(nv, 0.02); // how much ground one pixel covers, at most
  float soft = clamp(length(vec2(dFdx(s.coast), dFdy(s.coast))), px * 0.6, most), softEdge = clamp(length(vec2(dFdx(edge), dFdy(edge))), px * 0.6, most);
  float land = clamp(s.coast / soft + 0.5, 0.0, 1.0) * uLand;

  // ---- The grooves. From far away a picture of them that gets softer by itself, close by each one as a line with two walls.
  float turnTo = asin(clamp(uGroove.y * (p.y / uR) - uGroove.z * (p.z / uR), -1.0, 1.0)), phase = uGroove.x + turnTo * uGroove.w, fine = 1.0 - smoothstep(0.22, 0.6, fwidth(phase));
  float which = floor(phase), wall = sin(phase * 2.0 * PI), loud = fract(sin(which * 12.9898) * 43758.5453), lines = mix(0.2 + band.r * 1.7, mix(0.8, 0.35 + (0.5 + 0.5 * wall) * (0.5 + loud), fine), uLanded), open = mix(band.a, 1.0, uLanded);

  // ---- The lamp on it: a long bright line across the grooves, the same over sea and land, and a second, fainter one from behind
  float wide = 0.75 + band.g * 0.6, skew = (band.b - 0.5) * 0.09; vec3 lamp = mix(uKey, vec3(1.0, 0.955, 0.89), 0.6);
  vec2 a = across(uLight, v, n, e, up, skew), c2 = across(uBack, v, n, e, up, -skew); float fade = smoothstep(-0.02, 0.5, nl) / (1.0 + 0.55 * a.y * a.y);
  float core = exp(-sq(a.x / (0.030 * wide))) * 2.4 + 0.07 * exp(-abs(a.x) / (0.06 * wide)), halo = exp(-sq(a.x / 0.26)) * fade;
  vec3 col = lamp * core * fade * lines * open * (1.0 - 0.85 * uLanded);
  col += uRim * (exp(-sq(c2.x / (mix(0.035, 0.10, uLanded) * wide))) + 0.10 * exp(-abs(c2.x) / 0.09)) * smoothstep(0.0, 0.45, dot(n, uBack) + 0.1 * uLanded) / (1.0 + 0.55 * c2.y * c2.y) * lines * open * mix(0.30, 0.10, uLanded);

  // ---- The light behind it
  vec3 seep = world.rgb * world.rgb; col += seep * 0.16 * lines * (0.4 + 0.6 * nv) * (1.0 - uLanded) * (1.0 - land);
  if (land > 0.0) {
    float crest; vec4 c = lit(s.id, m, crest), at = texelFetch(uState, ivec2(s.id, 3), 0), way = texelFetch(uState, ivec2(s.id, 4), 0);
    float mine = uMine > 0 && s.id == uMine ? uLanded : 0.0, has = step(0.01, c.a), isUp = s.id == uUp ? uStep : 0.0;
    // Colored vinyl is not even: thicker toward the borders and in streaks that run through it, and where it is thicker its color is deeper and darker.
    float bend = texture(uGrain, vec2(dot(m, way.xyz) * 1.9 + way.w, 0.5)).r, grain = texture(uGrain, vec2(dot(m, cross(way.xyz, at.xyz)) * mix(1.3, uR * 0.02, uLanded) + bend * 0.12 + way.w, 0.5)).r - 0.5;
    float far = length(m - at.xyz) / at.w, thick = 1.0 + (1.9 * (1.0 - world.a) + 0.25 * min(far * far, 3.0)) * (1.0 - uLanded) + 1.0 * grain;
    float shine = power(c.a) * (1.0 + 0.9 * halo) * (1.0 - 0.6 * uStep * (1.0 - step(0.001, isUp))) * (1.0 + isUp) * mix(1.0, 0.05, uLanded); vec3 tint = c.rgb;
    float pool = 0.20 * exp(-sq(r / 1.25)) + 0.05 * exp(-r / 1.3); tint = mix(tint, uKey, mine); shine = mix(shine, pool * uStrength, mine); thick += mine * (1.0 - exp(-sq(r / 2.2))) * 1.2;
    vec3 through = pow(tint, vec3(max(thick, 0.4))) * shine + tint * crest * has * 0.9; through *= mix(1.0, 0.62 + 0.5 * lines, 0.8) * (0.35 + 0.65 * nv);
    // The seam: a fine cut that no light comes through.
    float gap = max(0.75 * softEdge, 0.010 / uR), seam = smoothstep(gap - 0.6 * softEdge, gap + 0.6 * softEdge, edge);
    col = col * mix(1.0, mix(0.35, 1.0, seam), land) + through * seam * land;
    vec3 dx = dFdx(p), dy = dFdy(p), r1 = cross(dy, n), r2 = cross(n, dx); vec3 g = (dFdx(edge) * r1 + dFdy(edge) * r2) * sign(dot(dx, r1)); g /= max(length(g), 1e-9);
    float lip = seam * (1.0 - smoothstep(gap, gap + max(1.2 * softEdge, 0.016 / uR), edge)) * land; col += lip * (lamp * (0.004 + 0.05 * sq(max(dot(-g, uLight), 0.0)) * smoothstep(-0.1, 0.4, nl)) + uRim * 0.10 * uLanded * sq(max(dot(-g, uBack), 0.0)) * exp(-r * 0.12));
  }

  // ---- The edge of the ball, the horizon when I stand on it
  float side = smoothstep(0.1, 0.95, dot(n, uBack)), ring = exp(-sq((limb - 1.0) / 1.0));
  col += mix(uRim * (side * (ring * 1.2 + 0.035 * pow(1.0 - nv, 5.0))) + lamp * ring * 0.22 * smoothstep(0.5, 1.0, nl), uRim * ring * 0.5 * exp(-sq((d.x - 0.1) / 0.45)), uLanded);
  col = mix(sky(limb), col, clamp(limb + 0.5, 0.0, 1.0));
  o = vec4(dither(toScreen(col)), 1.0 - uMirror * exp(-sq(r / 2.4)));
}`;

/** A country too small to see: a drop of colored vinyl in the surface, always a few pixels wide, with a hint of its light around it. */
export const DROP_V = `in vec4 aAt; uniform mat4 uViewProj; uniform mat3 uTurn; uniform vec3 uEye; uniform float uR, uLeast; uniform vec2 uScreen; uniform int uUp; uniform float uStep; flat out int vId; flat out vec3 vM; flat out float vSize; out vec2 vAt;
void main() {
  int id = int(aAt.w); vec3 n = uTurn * aAt.xyz, p = n * uR - vec3(0.0, uR, 0.0), v = normalize(uEye - p); vec4 c = uViewProj * vec4(p, 1.0), t = uViewProj * vec4(p + (n - v * dot(n, v)), 1.0); float facing = dot(n, v);
  vId = id; vM = aAt.xyz; vSize = uLeast * (id == uUp ? 1.0 + 0.7 * uStep : 1.0); vAt = (vec2(gl_VertexID & 1, gl_VertexID >> 1) * 2.0 - 1.0) * vSize * 4.0;
  // It lies flat, so it is narrower toward the edge of the ball.
  vec2 out1 = (t.xy / t.w - c.xy / c.w) * uScreen; float l = length(out1); out1 = l > 0.01 ? out1 / l : vec2(1.0, 0.0); vec2 q = out1 * vAt.x * max(facing, 0.12) + vec2(-out1.y, out1.x) * vAt.y;
  gl_Position = facing < 0.02 ? vec4(2.0, 2.0, 2.0, 1.0) : vec4(c.xy / c.w + q * 2.0 / uScreen, 0.0, 1.0);
}`;
export const DROP_F = `${STATE} ${GLSL.tone}
flat in int vId; flat in vec3 vM; flat in float vSize; in vec2 vAt; uniform float uStep, uAway; uniform int uUp; out vec4 o;
void main() {
  float crest, r = length(vAt) / vSize, up = vId == uUp ? uStep : 0.0; vec4 c = lit(vId, vM, crest); float has = step(0.01, c.a), px = 1.0 / vSize;
  float shine = (0.10 * has + power(c.a) * 1.2) * (1.0 - 0.6 * uStep * (1.0 - step(0.001, up))) * (1.0 + 1.2 * up) + crest * has, inside = 1.0 - smoothstep(1.0 - px, 1.0, r), seam = exp(-pow((r - 1.0) * vSize / 0.9, 2.0));
  vec3 col = pow(c.rgb, vec3(0.8 + 1.4 * r * r)) * shine * inside + c.rgb * c.rgb * shine * 0.16 * exp(-max(r - 1.0, 0.0) * 1.5) * (1.0 - inside) * smoothstep(4.0, 2.0, r) + vec3(0.006) * seam;
  o = vec4(toScreen(col), max(inside * 0.5, seam * 0.6)) * uAway;
}`;
