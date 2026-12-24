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
}`;

/** The colored light the countries throw on the vinyl next to them: the whole world small, painted in its colors, then made soft in two steps. Square roots, so that the dark tones have enough steps. */
export const GLOW_F = `${STATE}
in vec2 vUv; uniform sampler2D uFromMap; uniform int uPass; out vec4 o;
void main() {
  float lat = (vUv.y - 0.5) * 3.14159265, lon = (vUv.x - 0.5) * 6.2831853; vec3 sum = vec3(0.0); float all = 0.0;
  if (uPass == 0) {
    vec2 dot1 = 1.0 / vec2(512.0, 256.0); vec3 m = vec3(cos(lat) * sin(lon), sin(lat), cos(lat) * cos(lon));
    for (int k = 0; k < 4; k++) { vec2 at = vUv + dot1 * (vec2(k & 1, k >> 1) - 0.5) * 0.5; vec4 w = textureLod(uFromMap, at, 0.0); int id = int(texelFetch(uFromMap, ivec2(at * vec2(textureSize(uFromMap, 0))), 0).a * 255.0 + 0.5); float c; if (w.r > 0.5 && id > 0) { vec4 s = lit(id, m, c); sum += s.rgb * (s.a * s.a + c * step(0.01, s.a)); } }
    o = vec4(sqrt(sum / 4.0), 1.0); return;
  }
  vec2 way = uPass == 1 ? vec2(1.0 / 512.0 / max(0.12, cos(lat)), 0.0) : vec2(0.0, 1.0 / 256.0);
  for (int k = -8; k <= 8; k++) { float w = exp(-abs(float(k)) * 0.42); vec3 c = textureLod(uFromMap, vUv + way * float(k), 0.0).rgb; sum += w * c * c; all += w; }
  o = vec4(sqrt(sum / all), 1.0);
}`;

export const BALL_F = `${STATE} ${GLSL.dither} ${GLSL.tone}
in vec3 vRay; out vec4 o;
uniform sampler2D uWorld, uNear0, uNear1, uNear2, uGlow, uBands, uLabel;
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

/** What a grooved surface gives back of a light: a long bright line across the grooves, however the record is turned. */
float streak(vec3 l, vec3 v, vec3 n, vec3 e, vec3 up, float wide, float skew) {
  vec3 h = normalize(l + v); float x = dot(e, h) + skew * dot(up, h), y = dot(up, h) / max(dot(n, h), 0.05);
  return (exp(-sq(x / (0.045 * wide))) + 0.16 * exp(-sq(x / (0.2 * wide)))) / (1.0 + 0.8 * y * y) * smoothstep(-0.02, 0.4, dot(n, l));
}

vec3 sky(float limb) { limb = min(limb, 0.0); // above the horizon: black, with a breath of the room's color where it meets the ground
  return uKey * uStrength * uLanded * 0.02 * exp(limb * 0.012) + uRim * 0.5 * uLanded * exp(limb * 0.9);
}

void main() {
  vec3 d = normalize(vRay); float b = dot(uEye, d) + uR * d.y, q = b * b - uC, limb = q * uLimb; // pixels inside the edge of the ball
  if (limb < -1.0) { o = vec4(dither(toScreen(sky(limb))), 1.0); return; }
  float t = uC / (sqrt(max(q, 0.0)) - b); vec3 p = uEye + d * t, n = normalize(vec3(p.x, p.y + uR, p.z)), v = -d, m = n * uTurn;
  float nv = max(dot(n, v), 0.0), px = t * uPix / uR, lat = asin(clamp(m.y, -1.0, 1.0)), lon = atan(m.x, m.z), r = length(p.xz);
  vec3 e = uTurn * normalize(vec3(m.z, 0.0, -m.x)), up = cross(n, e), h = normalize(uLight + v); float nl = dot(n, uLight), nh = max(dot(n, h), 0.0);

  // ---- What is here
  vec2 uv = vec2(lon / (2.0 * PI) + 0.5, lat / PI + 0.5); vec4 w = textureLod(uWorld, uv, 0.0), band = texture(uBands, vec2(uv.y, 0.5));
  Spot s = Spot((w.r * 2.0 - 1.0) * uReach, -uReach, w.b * uReach, int(texelFetch(uWorld, ivec2(uv * vec2(textureSize(uWorld, 0))), 0).a * 255.0 + 0.5));
  near(uNear2, uAt2, uSize2, m, s); near(uNear1, uAt1, uSize1, m, s); near(uNear0, uAt0, uSize0, m, s);
  if (uLand == 0.0) s = Spot(-uReach, -uReach, uReach, 0);
  if (uDisc > 0.0 && r < uDisc * 1.5 && p.y > -uDisc) { float ring = (uDisc - r) / uR; if (ring > 0.0) { s.id = uMine; s.line = ring; s.coast = max(s.coast, ring); } else s.line = min(s.line, -ring); s.mine = max(s.mine, ring); }
  float edge = min(abs(s.coast), s.line), soft = max(length(vec2(dFdx(s.coast), dFdy(s.coast))), px * 0.6), softEdge = max(length(vec2(dFdx(edge), dFdy(edge))), px * 0.6);
  float land = clamp(s.coast / soft + 0.5, 0.0, 1.0) * uLand;

  // ---- Vinyl
  float wide = 0.55 + band.g * 1.1, skew = (band.b - 0.5) * 0.12, ridge = mix(1.0, band.r * 1.9, 0.75);
  float main1 = streak(uLight, v, n, e, up, wide, skew) * band.a, back1 = streak(uBack, v, n, e, up, wide * 1.2, -skew) * band.a;
  vec3 lamp = mix(uKey, vec3(1.0, 0.95, 0.88), 0.45), vinyl = (lamp * main1 * 1.15 + uRim * back1 * 0.22) * ridge * mix(1.0, 0.35, uLanded);
  vinyl += lamp * exp(-(1.0 - nh) * 420.0) * 0.10 * (1.0 - uLanded) + uFill * 0.0025 * sq(1.0 - nv);
  // Close by, every groove is a line of its own: its walls turn toward the lamp and away again.
  float phase = uGroove.x + asin(clamp(uGroove.y * (p.y / uR) - uGroove.z * (p.z / uR), -1.0, 1.0)) * uGroove.w, fine = fwidth(phase), wall = sin(phase * 2.0 * PI) * (1.0 - smoothstep(0.25, 0.6, fine)) * uLanded;
  vec3 glow = sq(1.0) * textureLod(uGlow, uv, 0.0).rgb; glow *= glow; vinyl += glow * 0.5 * (0.35 + 0.65 * band.r) * (1.0 - uLanded * 0.85) * (0.4 + 0.6 * nv);

  // ---- Land
  vec3 col = vinyl; float crest = 0.0; vec3 mineGlow = vec3(0.0);
  float pool = exp(-sq(r / 2.6)) * 0.55 + exp(-r / 5.0) * 0.18;
  if (land > 0.0) {
    vec4 c = lit(s.id, m, crest), at = texelFetch(uState, ivec2(s.id, 3), 0); bool my = uLanded > 0.0 && s.mine > -px && uMine > 0 && s.id == uMine; bool up1 = s.id == uUp;
    float far = length(m - at.xyz) / at.w, level = c.a, shine = level * level * (0.5 + 0.7 * exp(-far * far)); vec3 glass = c.rgb;
    float isUp = up1 ? uStep : 0.0; shine *= 1.0 - 0.55 * uStep * (up1 ? 0.0 : 1.0); shine = shine * (1.0 + isUp * 0.7) + crest * step(0.01, level) * 0.8;
    if (uLanded > 0.0) { shine *= mix(1.0, 0.16, uLanded); if (my) { glass = mix(glass, uKey, uLanded); shine = mix(shine, pool * uStrength, uLanded); } }
    vec3 body = glass * shine * (0.35 + 0.65 * nv) + (glass * step(0.01, level) * 0.05 + 0.012) * max(nl, 0.0) * lamp;
    float sheen = pow(nh, 26.0) * 0.10 + pow(nh, 160.0) * 0.10; body += lamp * sheen * smoothstep(0.0, 0.3, nl) * mix(1.0, 0.25, uLanded);
    // The edge: first the dark gap to the neighbour, then the bevel, which looks outward and catches the lamp on one side of the country only.
    float gap = max(0.55 * softEdge, 0.012 / uR), slope = max(1.3 * softEdge, 0.035 / uR), x = (edge - gap) / slope, bevel = 1.0 - smoothstep(0.7, 1.1, x);
    vec3 dx = dFdx(p), dy = dFdy(p), r1 = cross(dy, n), r2 = cross(n, dx); float det = dot(dx, r1); vec3 g = (dFdx(edge) * r1 + dFdy(edge) * r2) * sign(det); g /= max(length(g), 1e-9);
    vec3 nb = normalize(n - g * 0.9 * bevel); float facing = max(dot(nb, uLight), 0.0), glint = pow(max(dot(nb, h), 0.0), 14.0);
    body = mix(body, glass * (shine * 1.25 + 0.02 * step(0.01, level)) + lamp * (facing * 0.035 + glint * 0.30 * mix(1.0, 0.5, uLanded)), bevel);
    body *= smoothstep(gap - 0.5 * softEdge, gap + 0.5 * softEdge, edge);
    col = mix(vinyl * smoothstep(0.0, 1.6 * soft + 0.02 / uR, -s.coast), body, land);
  }

  // ---- The edge of the ball, the horizon when I stand on it
  float ring = exp(-sq((limb - 1.0) / 1.1)), side = smoothstep(-0.1, 0.9, dot(n, uBack)) * 0.9 + smoothstep(0.1, 1.0, nl) * 0.28;
  col += ring * mix(uRim * side, uRim * 0.7 * exp(-sq(d.x / 0.5)), uLanded);
  col = mix(sky(limb), col, clamp(limb + 0.5, 0.0, 1.0));
  o = vec4(dither(toScreen(col)), 1.0 - uMirror * exp(-sq(r / 2.4)));
}`;

/** A bead of glass in a dark setting, always a few pixels wide. */
export const BEAD_V = `in vec4 aAt; uniform mat4 uViewProj; uniform mat3 uTurn; uniform vec3 uEye; uniform float uR, uLeast; uniform vec2 uScreen; uniform int uUp; uniform float uStep; flat out int vId; flat out vec3 vM; flat out float vPx; out vec2 vAt; flat out float vFade;
void main() {
  int id = int(aAt.w); vec3 n = uTurn * aAt.xyz, p = n * uR - vec3(0.0, uR, 0.0); vec4 c = uViewProj * vec4(p, 1.0); float facing = dot(n, normalize(uEye - p));
  vId = id; vM = aAt.xyz; vPx = uLeast * (id == uUp ? 1.0 + 0.5 * uStep : 1.0) + 1.5; vFade = smoothstep(0.02, 0.2, facing);
  vAt = (vec2(gl_VertexID & 1, gl_VertexID >> 1) * 2.0 - 1.0) * vPx; gl_Position = facing < 0.0 ? vec4(2.0, 2.0, 2.0, 1.0) : vec4(c.xy / c.w + vAt * 2.0 / uScreen, 0.0, 1.0);
}`;
export const BEAD_F = `${STATE} ${GLSL.tone}
flat in int vId; flat in vec3 vM; flat in float vPx; flat in float vFade; in vec2 vAt; uniform vec3 uKey; uniform float uStep, uAway; uniform int uUp; out vec4 o;
void main() {
  float r = length(vAt), size = vPx - 1.5; float a = clamp(vPx - r, 0.0, 1.0); if (a <= 0.0) discard; float crest; vec4 c = lit(vId, vM, crest);
  float inside = clamp(size - r + 0.5, 0.0, 1.0), up = vId == uUp ? uStep : 0.0; vec2 q = vAt / size; float dome = sqrt(max(0.0, 1.0 - dot(q, q))), spot = exp(-dot(q - vec2(-0.34, 0.4), q - vec2(-0.34, 0.4)) * 14.0);
  vec3 col = c.rgb * ((c.a * c.a * 1.1 + 0.10 * step(0.01, c.a)) * (0.55 + 0.6 * dome) * (1.0 - 0.55 * uStep * (1.0 - step(0.5, up))) + crest * step(0.01, c.a)) * (1.0 + up) + 0.012 + mix(uKey, vec3(1.0), 0.5) * spot * 0.35;
  o = vec4(toScreen(col * inside), 1.0) * a * vFade * uAway;
}`;
