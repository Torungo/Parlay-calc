/** The planet's shaders: the ball with its grooves, the land and the horizon, and the small drops for countries nobody could hit. */
import { GLSL } from '../core/gl';

/**
 * A round net around the spot under the camera, out to the horizon and a little past it. The picture itself is worked out per pixel from the
 * exact ball, so the net only has to cover it and to give the depth.
 */
export const BALL_V = `layout(location = 0) in vec2 aAt; uniform mat4 uViewProj; uniform vec3 uEye; uniform float uR, uSkirt; out vec3 vRay;
void main() {
  vec3 e = uEye + vec3(0.0, uR, 0.0), a = normalize(e), u = normalize(cross(vec3(0.0, 0.0, 1.0), a)), w = cross(a, u); float far = acos(min(1.0, uR / length(e))), r = min(aAt.x, 1.0), s = far * r * r * r, c = aAt.y * 6.2831853;
  vec3 n = cos(s) * a + sin(s) * (cos(c) * u + sin(c) * w), p = n * uR - vec3(0.0, uR, 0.0);
  if (aAt.x > 1.0) p += n * length(p - uEye) * uSkirt; // past the horizon: the dark above it
  vRay = p - uEye; gl_Position = uViewProj * vec4(p, 1.0); if (aAt.x > 1.0) gl_Position.z = gl_Position.w * 0.999999;
}`;

/** What every part of the picture must know about the countries. */
const STATE = `uniform sampler2D uState; uniform vec3 uFrom[2]; uniform vec4 uFront; uniform ivec2 uUp; uniform vec2 uStep; uniform float uAside;
// uFront: for each wave how far it has come, and how strong it is. uUp, uStep: the country I point at and the one before it, and how far they stand out.
/** Color (rgb) and level (a) of a country, here and now: a wave of new values may just be passing. \`crest\` is the wave itself. */
vec4 lit(int id, vec3 m, out float crest) {
  vec4 a = texelFetch(uState, ivec2(id, 0), 0); crest = 0.0;
  if (uFront.x >= 0.0) { float c = length(m - uFrom[0]); a = mix(a, texelFetch(uState, ivec2(id, 1), 0), smoothstep(uFront.x, uFront.x - 0.14, c)); crest += uFront.y * exp(-pow((c - uFront.x + 0.09) * 11.0, 2.0)); }
  if (uFront.z >= 0.0) { float c = length(m - uFrom[1]); a = mix(a, texelFetch(uState, ivec2(id, 2), 0), smoothstep(uFront.z, uFront.z - 0.14, c)); crest += uFront.w * exp(-pow((c - uFront.z + 0.09) * 11.0, 2.0)); }
  return a;
}
float raised(int id) { return id == uUp.x ? uStep.x : id == uUp.y ? uStep.y : 0.0; }
/** How strong the light behind a country is. Most stay deep and quiet, a few burn. The one I point at burns more, the others step back. */
float power(float level, int id) { float l = level * level, up = min(raised(id), 1.2); return step(0.01, level) * ((0.05 + l * l * level * 1.2) * mix(1.0 - 0.62 * uAside, 1.7, min(up, 1.0)) + 0.16 * up); }`;

/**
 * The whole world small and soft. rgb: the colored light that seeps from the countries into the black vinyl next to them, as square roots, so that
 * the dark tones have enough steps. a: how deep inside a country this is, 0 at its border and 1 in the middle of a large one.
 * Pass 0 paints it, 1 and 2 make it soft, 3 draws it out along the grooves for a planet that turns too fast to be seen.
 */
export const GLOW_F = `${STATE}
in vec2 vUv; uniform sampler2D uFromMap; uniform int uPass; uniform float uDraw; out vec4 o;
void main() {
  float lat = (vUv.y - 0.5) * 3.14159265, lon = (vUv.x - 0.5) * 6.2831853, all = 0.0; vec4 sum = vec4(0.0);
  if (uPass == 0) {
    vec2 one = 1.0 / vec2(512.0, 256.0); vec3 m = vec3(cos(lat) * sin(lon), sin(lat), cos(lat) * cos(lon));
    for (int k = 0; k < 4; k++) {
      vec2 at = vUv + one * (vec2(k & 1, k >> 1) - 0.5) * 0.5; vec4 w = textureLod(uFromMap, at, 0.0); int id = int(texelFetch(uFromMap, ivec2(at * vec2(textureSize(uFromMap, 0))), 0).a * 255.0 + 0.5);
      float c; if (w.r > 0.5 && id > 0) { vec4 s = lit(id, m, c); sum += vec4(s.rgb * s.rgb * (power(s.a, id) + c * step(0.01, s.a)), min(w.r * 2.0 - 1.0, w.b)); }
    }
    o = vec4(sqrt(sum.rgb / 4.0), sum.a / 4.0); return;
  }
  vec2 way = uPass == 1 ? vec2(1.0 / 512.0 / max(0.12, cos(lat)), 0.0) : uPass == 2 ? vec2(0.0, 1.0 / 256.0) : vec2(uDraw / 8.0, 0.0);
  for (int k = -8; k <= 8; k++) { float w = uPass == 3 ? 1.0 : exp(-abs(float(k)) * 0.42); vec4 c = textureLod(uFromMap, vUv + way * float(k), 0.0); sum += w * vec4(c.rgb * c.rgb, c.a); all += w; }
  o = vec4(sqrt(sum.rgb / all), sum.a / all);
}`;

/** The ground I stand on, put together from its ingredients. They do not change while the camera rests, only the light in the room does. `a`: lamp, second light, light from below, thickness (0 = not colored by the room). */
const GROUND = `uniform vec3 uKey, uRim; uniform float uStrength;
vec3 lampOf() { return mix(uKey, vec3(1.0, 0.965, 0.90), 0.72); }
vec3 ground(vec4 a, vec3 rest) {
  vec3 light = lampOf() * a.x + uRim * a.y; if (a.w <= 0.0) return light + rest;
  return light * mix(vec3(1.0), 0.06 + uKey * 0.60, 0.4) + pow(uKey, vec3(a.w)) * a.z * uStrength + rest;
}`;

/**
 * The planet is one pressing: black vinyl, and where there is land the vinyl is colored and lets light through. So there is one surface with one
 * set of grooves, and the lamp runs over sea and land alike. The color is only ever light that comes from behind.
 *
 * It is compiled three times, each without what it does not need. orbit: the ball. fall: on the way, from the one to the other. ground: does not
 * paint, but writes the ingredients of the ground into two pictures, see `GROUND` and `REST_F`.
 */
export const ballF = (kind: 'orbit' | 'fall' | 'ground'): string => { const orbit = kind === 'orbit', ground = kind === 'ground'; return `precision highp sampler2D;
${STATE} ${GLSL.dither} ${GLSL.tone} ${GROUND}
in vec3 vRay; ${ground ? 'layout(location = 0) out vec4 o; layout(location = 1) out vec4 o2;' : 'out vec4 o;'}
uniform sampler2D uWorld, uNear0, uNear1, uNear2, uGlow, uDrawn, uBands, uGrain, uLabel;
uniform mat3 uTurn, uAt0, uAt1, uAt2; uniform vec2 uSize0, uSize1, uSize2; uniform float uReach;
uniform vec3 uEye, uLight, uBack; uniform float uR, uC, uLimb, uPix, uLanded, uLand, uMirror, uDisc, uFast, uOn; uniform vec2 uRise; uniform int uMine; uniform vec4 uGroove, uCap[2];
#define LANDED ${orbit ? '0.0' : ground ? '1.0' : 'uLanded'}
const float PI = 3.14159265;
float sq(float x) { return x * x; }

struct Spot { float coast, line; int id; }; // distances in radii
vec2 onMap(vec3 m) { return vec2(atan(m.x, m.z) / (2.0 * PI) + 0.5, asin(clamp(m.y, -1.0, 1.0)) / PI + 0.5); }
Spot there(vec2 uv) { vec4 w = textureLod(uWorld, uv, 0.0); return Spot((w.r * 2.0 - 1.0) * uReach, w.b * uReach, int(texelFetch(uWorld, ivec2(uv * vec2(textureSize(uWorld, 0))), 0).a * 255.0 + 0.5)); }
bool near(sampler2D map, mat3 at, vec2 size, vec3 m, out Spot s) {
  vec3 q = m * at; if (q.y < 0.0 || max(abs(q.x), abs(q.z)) >= size.x * 0.98) return false;
  vec2 uv = vec2(q.x, -q.z) / size.x * 0.5 + 0.5; vec4 v = textureLod(map, uv, 0.0);
  s = Spot((v.r * 2.0 - 1.0) * size.y, v.b * size.y, int(texelFetch(map, ivec2(uv * 1024.0), 0).a * 255.0 + 0.5)); return true;
}

/** Which way the grooves throw a light: x across the bright line they make, y along it. */
vec2 across(vec3 l, vec3 v, vec3 n, vec3 e, vec3 up, float skew) { vec3 h = normalize(l + v); return vec2(dot(e, h) + skew * dot(up, h), dot(up, h) / max(dot(n, h), 0.05)); }

/** Above the horizon: black, with a breath of the room's color on the horizon itself. */
vec4 sky(float limb) { limb = min(limb, 0.0); return vec4(0.0, 0.30 * exp(limb * 1.2), 0.004 * exp(limb * 0.03), 1.0); }

void main() {
  vec3 d = normalize(vRay); float b = dot(uEye, d) + uR * d.y, q = b * b - uC, limb = q * uLimb; // pixels inside the edge of the ball
  if (limb < -1.0) { ${ground ? 'o = sky(limb); o2 = vec4(0.0, 0.0, 0.0, 1.0);' : 'o = vec4(dither(toScreen(ground(sky(limb), vec3(0.0)) * LANDED)), 1.0);'} return; }
  float t = uC / (sqrt(max(q, 0.0)) - b); vec3 p = uEye + d * t, n = normalize(vec3(p.x, p.y + uR, p.z)), v = -d, m = n * uTurn;
  ${ground ? '' : `
  // ---- The country I point at stands a little out of the record. Its top may cover this pixel, or its side.
  float side = -1.0; vec3 flat1 = m; // how far down its side I look
  for (int j = 0; j < 2; j++) if (uRise[j] > 0.0 && side < 0.0 && dot(flat1, uCap[j].xyz) > uCap[j].w) for (int k = 0; k < 7; k++) {
    float high = 1.0 + uRise[j] * (1.0 - float(k) / 7.0), c = uC + uR * uR * (1.0 - high * high); vec3 p1 = uEye + d * (c / (sqrt(max(b * b - c, 0.0)) - b)), n1 = normalize(vec3(p1.x, p1.y + uR, p1.z)), m1 = n1 * uTurn; Spot a = there(onMap(m1));
    if (a.id == uUp[j] && min(a.coast, a.line) > 0.0) { side = float(k) / 7.0; p = p1; n = n1; m = m1; break; }
  }`}
  float nv = max(dot(n, v), 0.0), px = t * uPix / uR, r = length(p.xz), nl = dot(n, uLight); vec2 uv = onMap(m);
  vec3 e = uTurn * normalize(vec3(m.z, 0.0, -m.x)), up = cross(n, e);

  // ---- What is here, from the finest map that knows it
  vec4 band = texture(uBands, vec2(uv.y, 0.5)); Spot s;
  float coarse = 0.0; // the size of its dots, where they are large enough to be seen
  ${orbit ? 's = there(uv);' : 'if (!near(uNear0, uAt0, uSize0, m, s) && !near(uNear1, uAt1, uSize1, m, s) && !near(uNear2, uAt2, uSize2, m, s)) { s = there(uv); coarse = uReach * 0.25; }'}
  if (uLand == 0.0) s = Spot(-uReach, uReach, 0);
  ${orbit ? '' : `// A country smaller than the crate is a round piece to stand on, with its own outline cut into it.
  if (uDisc > 0.0 && r < uDisc * 1.5 && p.y > -uDisc) { float ring = (uDisc - r) / uR; if (ring > 0.0) s = Spot(ring, min(ring, min(abs(s.coast), s.line)), uMine); else s.line = min(s.line, -ring); }`}
  float edge = min(abs(s.coast), s.line), most = 1.2 * px / max(nv, 0.02); // how much ground one pixel covers, at most
  float soft = clamp(length(vec2(dFdx(s.coast), dFdy(s.coast))), px * 0.6, most), softEdge = clamp(length(vec2(dFdx(edge), dFdy(edge))), px * 0.6, most);
  float land = clamp(s.coast / soft + 0.5, 0.0, 1.0) * uLand;

  // ---- The grooves. From far away a picture of them that gets softer by itself, close by each one as a line with two walls.
  float lines = 0.2 + band.r * 1.7;
  ${orbit ? '' : `float phase = uGroove.x + asin(clamp(uGroove.y * (p.y / uR) - uGroove.z * (p.z / uR), -1.0, 1.0)) * uGroove.w, fine = 1.0 - smoothstep(0.22, 0.6, fwidth(phase)), loud = fract(sin(floor(phase) * 12.9898) * 43758.5453);
  lines = mix(lines, mix(0.8, 0.35 + (0.5 + 0.5 * sin(phase * 2.0 * PI)) * (0.5 + loud), fine), LANDED);`}
  float open = mix(band.a, 1.0, LANDED), groove = lines * open;

  // ---- The lamp on it: a long bright line across the grooves, the same over sea and land, and a second, fainter one from behind
  float wide = 0.8 + band.g * 0.4, skew = (band.b - 0.5) * 0.06; vec2 a = across(uLight, v, n, e, up, skew), c2 = across(uBack, v, n, e, up, -skew); float fade = smoothstep(-0.02, 0.5, nl) / (1.0 + 0.55 * a.y * a.y) * uOn;
  float core = exp(-sq(a.x / (0.019 * wide))) * 3.2 + 0.40 * exp(-sq(a.x / (0.05 * wide))) + 0.045 * exp(-abs(a.x) / 0.075), halo = exp(-sq(a.x / 0.24)) * fade;
  float byLamp = core * fade * groove * (1.0 - 0.85 * LANDED), byBack = (exp(-sq(c2.x / (mix(0.035, 0.10, LANDED) * wide))) + 0.10 * exp(-abs(c2.x) / 0.09)) * smoothstep(0.0, 0.45, dot(n, uBack) + 0.1 * LANDED) / (1.0 + 0.55 * c2.y * c2.y) * groove * mix(0.30, 0.10, LANDED) * uOn;
  float ring = exp(-sq((limb - 1.0) / 1.0)); byBack += ring * 0.5 * exp(-sq((d.x - 0.1) / 0.45)) * LANDED;

  // ---- The light behind it
  vec4 mix1 = vec4(0.0); vec3 rest = vec3(0.0), tint = vec3(0.0); float my = 0.0, has = 0.0, shine = 0.0, thick = 0.0;
  ${ground ? '' : 'vec4 world = textureLod(uGlow, uv, 0.0); rest = world.rgb * world.rgb * 0.16 * lines * (0.4 + 0.6 * nv) * (1.0 - LANDED) * (1.0 - land);'}
  if (land > 0.0) {
    float crest; vec4 c = lit(s.id, m, crest); has = step(0.01, c.a); tint = c.rgb; my = uMine > 0 && s.id == uMine ? 1.0 : 0.0;
    // Colored vinyl is not even. It is thicker toward the borders, and where it was poured in a second time: large soft pools, longer along the
    // grooves than across them. Where it is thicker its color is deeper and darker.
    float own = float(s.id) * 0.37; vec2 wash = mix(vec2(uv.x * 2.2, uv.y * 2.8), vec2(p.x, p.z * 2.6) * 0.028, LANDED) + vec2(own, own * 1.7); float pools = texture(uGrain, vec2(wash.x, 0.5)).r * texture(uGrain, vec2(wash.y, 0.5)).r;
    thick = 1.0 - 1.1 * (pools - 0.3); ${ground ? '' : 'vec4 at = texelFetch(uState, ivec2(s.id, 3), 0); float far = length(m - at.xyz) / at.w; thick += (1.6 * (1.0 - world.a) + 0.2 * min(far * far, 3.0) + 0.9 * (1.0 - c.a)) * (1.0 - LANDED);'}
    float through = (0.5 + 0.5 * lines) * (0.35 + 0.65 * nv); shine = power(c.a, s.id) * (1.0 + 0.9 * halo * (1.0 - LANDED)) * mix(1.0, 0.05, LANDED) * through;
    // The seam: a fine cut that no light comes through. The piece that stands out has none, light pours from its edge instead.
    float gap = max(max(0.75 * softEdge, 0.010 / uR), coarse * 0.8), seam = smoothstep(gap - 0.6 * softEdge, gap + 0.6 * softEdge, edge); ${ground ? '' : 'if (side >= 0.0) seam = 1.0;'}
    vec3 dx = dFdx(p), dy = dFdy(p), r1 = cross(dy, n), r2 = cross(n, dx); vec3 g = (dFdx(edge) * r1 + dFdy(edge) * r2) * sign(dot(dx, r1)); g /= max(length(g), 1e-9);
    float lip = seam * (1.0 - smoothstep(gap, gap + max(1.2 * softEdge, 0.016 / uR), edge)) * land, cut = mix(1.0, mix(0.35, 1.0, seam), land);
    byLamp = byLamp * cut + lip * (0.004 + 0.05 * sq(max(dot(-g, uLight), 0.0)) * smoothstep(-0.1, 0.4, nl)); byBack = byBack * cut + lip * 0.10 * LANDED * sq(max(dot(-g, uBack), 0.0)) * exp(-r * 0.12);
    // What I stand on glows in the color of the room, around the crate; the rest of the land in its own.
    float pool = (0.20 * exp(-sq(r / 1.25)) + 0.05 * exp(-r / 1.3)) * through * seam * land; mix1 = vec4(0.0, 0.0, pool, max(thick + (1.0 - exp(-sq(r / 2.2))) * 1.2, 0.4)) * my;
    rest += (pow(tint, vec3(max(thick, 0.4))) * shine ${ground ? '' : '+ tint * crest * has * 1.1 * through'}) * seam * land * (1.0 - my * LANDED);
    ${ground ? '' : 'float isUp = min(raised(s.id), 1.0); if (side == 0.0) rest += tint * lip * (0.35 + 0.5 * c.a) * isUp; else if (side > 0.0) { rest = tint * (0.10 + 0.9 * c.a * c.a) * (1.0 - 0.75 * side) * isUp; byLamp = byBack = 0.0; } else if (isUp > 0.0) { rest *= 1.0 - isUp; byLamp *= 1.0 - isUp; byBack *= 1.0 - isUp; }'}
  }
  // Light that falls on colored vinyl comes back in its color. On the ground, where it hardly shows, only darker.
  float grey = 0.06 + 0.60 * dot(tint, vec3(0.3, 0.6, 0.1)), some = land * has * (1.0 - my * LANDED);
  ${ground ? `float dull = mix(1.0, grey, some * 0.4); vec4 here = vec4(byLamp * dull, byBack * dull, mix1.zw), over = sky(limb); float inside = clamp(limb + 0.5, 0.0, 1.0);
  o = mix(over, here, inside); o2 = vec4(rest * inside, 1.0 - uMirror * exp(-sq(r / 2.4)));` : `vec3 lamp = lampOf(), col = (lamp * byLamp + uRim * byBack) * mix(vec3(1.0), mix(0.06 + tint * 0.60, vec3(grey), LANDED), some * (1.0 - 0.6 * LANDED)) + rest;
  ${orbit ? '' : 'if (my * land > 0.0) { vec3 stand = ground(vec4(byLamp, byBack, mix1.zw), rest); col = mix(col, stand, LANDED); }'}
  // Turning so fast that the eye cannot follow: the countries become rings of color in the grooves.
  if (uFast > 0.0) { vec3 drawn = textureLod(uDrawn, uv, 0.0).rgb; vec3 shape = lamp * core * fade * groove + drawn * drawn * (0.9 + 0.9 * halo) * (0.45 + 0.55 * lines) * (0.35 + 0.65 * nv); col = mix(col, shape, uFast); }

  // ---- The label, around the pole
  float out1 = 90.0 - (uv.y - 0.5) * 180.0;
  if (out1 < 7.4) {
    vec2 at = vec2(m.x, m.z) / max(length(m.xz), 1e-6) * out1 / 7.0; float one = px / max(nv, 0.05) * 180.0 / PI / 7.0, rim = length(at); vec3 print = textureLod(uLabel, at * 0.5 + 0.5, log2(max(one * 256.0, 1.0))).rgb;
    vec3 paper = print * mix(vec3(1.0), uKey, 0.25) * (0.02 + 0.75 * max(nl, 0.0)) * uOn;
    col = mix(paper, col, smoothstep(1.0 - one, 1.0, rim)); col = mix(vec3(0.0), col, smoothstep(0.075 - one, 0.075, rim));
  }

  // ---- The edge of the ball
  col += (uRim * smoothstep(0.1, 0.95, dot(n, uBack)) * (ring * 1.2 + 0.035 * pow(1.0 - nv, 5.0)) + lamp * ring * 0.22 * smoothstep(0.5, 1.0, nl)) * (1.0 - LANDED) * uOn;
  col = mix(ground(sky(limb), vec3(0.0)) * LANDED, col, clamp(limb + 0.5, 0.0, 1.0));
  o = vec4(dither(toScreen(col)), 1.0 - uMirror * exp(-sq(r / 2.4)));`}
}`; };
/** The ground once more, from the two pictures of its ingredients, in the light of this moment. */
export const REST_F = `precision highp sampler2D;
${GLSL.dither} ${GLSL.tone} ${GROUND}
uniform sampler2D uMix, uRest; out vec4 o;
void main() { ivec2 at = ivec2(gl_FragCoord.xy); vec4 rest = texelFetch(uRest, at, 0); o = vec4(dither(toScreen(ground(texelFetch(uMix, at, 0), rest.rgb))), rest.a); }`;

/** A country too small to see: a drop of colored vinyl in the surface, always a few pixels wide, with a hint of its light around it. */
export const DROP_V = `in vec4 aAt; uniform mat4 uViewProj; uniform mat3 uTurn; uniform vec3 uEye; uniform float uR, uLeast; uniform vec2 uScreen; uniform ivec2 uUp; uniform vec2 uStep; flat out int vId; flat out vec3 vM; flat out float vSize; out vec2 vAt;
void main() {
  int id = int(aAt.w); vec3 n = uTurn * aAt.xyz, p = n * uR - vec3(0.0, uR, 0.0), v = normalize(uEye - p); vec4 c = uViewProj * vec4(p, 1.0), t = uViewProj * vec4(p + (n - v * dot(n, v)), 1.0); float facing = dot(n, v);
  vId = id; vM = aAt.xyz; vSize = uLeast * (1.0 + 0.7 * (id == uUp.x ? uStep.x : id == uUp.y ? uStep.y : 0.0)); vAt = (vec2(gl_VertexID & 1, gl_VertexID >> 1) * 2.0 - 1.0) * vSize * 4.0;
  // It lies flat, so it is narrower toward the edge of the ball.
  vec2 out1 = (t.xy / t.w - c.xy / c.w) * uScreen; float l = length(out1); out1 = l > 0.01 ? out1 / l : vec2(1.0, 0.0); vec2 q = out1 * vAt.x * max(facing, 0.12) + vec2(-out1.y, out1.x) * vAt.y;
  gl_Position = facing < 0.02 ? vec4(2.0, 2.0, 2.0, 1.0) : vec4(c.xy / c.w + q * 2.0 / uScreen, 0.0, 1.0);
}`;
export const DROP_F = `${STATE} ${GLSL.tone}
flat in int vId; flat in vec3 vM; flat in float vSize; in vec2 vAt; uniform float uAway; out vec4 o;
void main() {
  float crest, r = length(vAt) / vSize; vec4 c = lit(vId, vM, crest); float has = step(0.01, c.a), px = 1.0 / vSize;
  float shine = power(c.a, vId) * 1.3 + 0.06 * has + crest * has, inside = 1.0 - smoothstep(1.0 - px, 1.0, r), seam = exp(-pow((r - 1.0) * vSize / 0.9, 2.0));
  vec3 col = pow(c.rgb, vec3(0.8 + 1.4 * r * r)) * shine * inside + c.rgb * c.rgb * shine * 0.16 * exp(-max(r - 1.0, 0.0) * 1.5) * (1.0 - inside) * smoothstep(4.0, 2.0, r) + vec3(0.006) * seam;
  o = vec4(toScreen(col), max(inside * 0.5, seam * 0.6)) * uAway;
}`;
