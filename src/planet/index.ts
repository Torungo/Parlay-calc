import { program, SCREEN } from '../core/gl';
import type { Layer, Stage } from '../core/stage';

/** Placeholder: a ball with a grid of latitude and longitude, to check the camera. */
export function createPlanet(stage: Stage): Layer {
  const { gl, rig } = stage, p = program(gl, SCREEN, `in vec2 vNdc; out vec4 o; uniform mat4 uInv, uViewProj; uniform mat4 uPlanet; uniform vec3 uEye; uniform float uR;
  void main() { vec4 q = uInv * vec4(vNdc, 1.0, 1.0); vec3 d = normalize(q.xyz / q.w - uEye), e = uEye + vec3(0.0, uR, 0.0); float b = dot(e, d), c = dot(e, e) - uR * uR, h = b * b - c;
    if (h < 0.0) discard; float t = -b - sqrt(h); if (t < 0.0) discard; vec3 n = (e + d * t) / uR, m = transpose(mat3(uPlanet)) * n / uR; float lat = degrees(asin(clamp(m.y, -1.0, 1.0))), lon = degrees(atan(m.x, m.z));
    vec2 g = abs(fract(vec2(lon, lat) / 10.0 + 0.5) - 0.5) / fwidth(vec2(lon, lat) / 10.0); float l = 1.0 - min(1.0, min(g.x, g.y)); vec4 w = uViewProj * vec4(uEye + d * t, 1.0); gl_FragDepth = w.z / w.w * 0.5 + 0.5; o = vec4(vec3(0.06 + 0.4 * l) * (0.3 + 0.7 * max(0.0, dot(n, normalize(vec3(-0.4, 0.8, 0.3))))), 1.0); }`);
  return { update: () => false, draw() { p.use(); gl.uniformMatrix4fv(p.u.uInv, false, rig.inverse); gl.uniformMatrix4fv(p.u.uViewProj, false, rig.viewProj); gl.uniformMatrix4fv(p.u.uPlanet, false, rig.planet); gl.uniform3fv(p.u.uEye, rig.eye); gl.uniform1f(p.u.uR, rig.now.radius); gl.drawArrays(gl.TRIANGLES, 0, 3); } };
}
