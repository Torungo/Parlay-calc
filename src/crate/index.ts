import { buffer, program } from '../core/gl';
import type { Layer, Stage } from '../core/stage';

/** Placeholder: some boards where the sleeves will stand. */
export function createCrate(stage: Stage): Layer {
  const { gl, rig } = stage, p = program(gl, `in vec3 aPos; uniform mat4 uViewProj; out vec3 vP; void main() { vP = aPos + vec3(0.0, 0.0, -0.06 * float(gl_InstanceID)); vP.z += 0.0; gl_Position = uViewProj * vec4(vP, 1.0); }`, `in vec3 vP; out vec4 o; void main() { o = vec4(vP.xy * 0.5 + 0.4, 0.2, 1.0); }`);
  const quad = buffer(gl, new Float32Array([-0.5, 0, 0, 0.5, 0, 0, 0.5, 1, 0, -0.5, 0, 0, 0.5, 1, 0, -0.5, 1, 0]));
  return { update: () => false, draw() { if (rig.landed < 0.4) return; p.use(); gl.uniformMatrix4fv(p.u.uViewProj, false, rig.viewProj); gl.bindBuffer(gl.ARRAY_BUFFER, quad); gl.enableVertexAttribArray(p.a.aPos); gl.vertexAttribPointer(p.a.aPos, 3, gl.FLOAT, false, 0, 0); gl.drawArraysInstanced(gl.TRIANGLES, 0, 6, 20); gl.disableVertexAttribArray(p.a.aPos); } };
}
