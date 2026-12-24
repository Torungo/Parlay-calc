/**
 * The planet: a ball of black vinyl with the countries set into it like lit glass. It is the first thing I see, the ground I fall to, and what
 * the crate stands on. All of that is one picture, drawn by one shader; this file turns it, listens to the pointer and hands over the numbers.
 */
import { COUNTRIES } from '@shared/countries';
import type { CountryId } from '@shared/types';
import { PLACES } from '../core/director';
import { buffer, program } from '../core/gl';
import { clamp, damp, lerp, normalize, RAD, set3, Spring, turn, vec3 } from '../core/math';
import type { Tones } from '../core/mood';
import { landingRadius, ORBIT, sphere } from '../core/rig';
import type { Layer, Stage, Touch } from '../core/stage';
import { go, useStore } from '../core/store';
import * as records from '../records';
import { bands, grain } from './bands';
import { Glass, tonesOf } from './glass';
import { decode, type Land } from './land';
import file from './land.bin?url';
import { Maps } from './maps';
import { follow, placeAt, Spin, touch, TILT } from './motion';
import { spot } from './raster';
import { BALL_F, BALL_V, DROP_F, DROP_V } from './shader';

/** Degrees per second when nobody touches it. */
const IDLE = 3.2;
/** Countries whose half width is less than this many degrees get a bead, and so do those that are only scattered islands. */
const TINY = 0.62;
/** The bead I stand on in a country that is smaller than the crate, in units. */
const DISC = 2.3;
const NUMBER: Record<CountryId, number> = Object.fromEntries(COUNTRIES.map((c, i) => [c.id, i + 1]));

let land: Promise<Land> | null = null;
/** The land is part of the site, but the ball does not wait for it. */
const load = (): Promise<Land> => (land ??= fetch(file).then((r) => { if (!r.ok || !r.body) throw new Error(`land: ${r.status}`); return new Response(r.body.pipeThrough(new DecompressionStream('gzip'))).arrayBuffer(); }).then(decode).catch((e) => { land = null; throw e; }));

export function createPlanet(stage: Stage): Layer {
  const { gl, rig, mood } = stage;
  const ball = program(gl, BALL_V, BALL_F), beads = program(gl, DROP_V, DROP_F), glass = new Glass(gl, stage.calm), band = bands(gl), sheet = grain(gl);
  let maps: Maps | null = null;
  void load().then((l) => { if (gl.isContextLost()) return; maps = new Maps(gl, l, Math.min(screen.width, screen.height) < 700); if (stage.calm) maps.step(true); stage.wake(); }, () => { window.addEventListener('online', () => stage.wake(), { once: true }); });

  // ---------- Shapes ----------
  const RINGS = [...Array.from({ length: 21 }, (_, i) => i / 20), 2], TURNS = 256, net = new Float32Array(RINGS.length * (TURNS + 1) * 2), faces = new Uint16Array((RINGS.length - 1) * TURNS * 6);
  RINGS.forEach((r, i) => { for (let j = 0; j <= TURNS; j++) net.set([r, j / TURNS], (i * (TURNS + 1) + j) * 2); });
  for (let i = 0, k = 0; i < RINGS.length - 1; i++) for (let j = 0; j < TURNS; j++) { const a = i * (TURNS + 1) + j, b = a + TURNS + 1; for (const v of [a, b, a + 1, a + 1, b, b + 1]) faces[k++] = v; }
  const ballShape = gl.createVertexArray()!; gl.bindVertexArray(ballShape); buffer(gl, net); gl.enableVertexAttribArray(ball.a.aAt); gl.vertexAttribPointer(ball.a.aAt, 2, gl.FLOAT, false, 0, 0); buffer(gl, faces, gl.ELEMENT_ARRAY_BUFFER);
  const small = COUNTRIES.filter((c) => c.dot || PLACES[c.id][2] < TINY), at = [0, 0, 0];
  const beadShape = gl.createVertexArray()!, middles = Float32Array.from(small.flatMap((c) => { sphere(at, PLACES[c.id][0], PLACES[c.id][1]); return [...at, NUMBER[c.id]]; }));
  gl.bindVertexArray(beadShape); buffer(gl, middles); gl.enableVertexAttribArray(beads.a.aAt); gl.vertexAttribPointer(beads.a.aAt, 4, gl.FLOAT, false, 0, 0); gl.vertexAttribDivisor(beads.a.aAt, 1); gl.bindVertexArray(null);

  // ---------- Turning ----------
  const now = rig.now, zoom = new Spring(1, 1.6, 1), q = vec3(), held = { lon: 0, lat: 0 }, east = new Spring(0, 0.75, 1), north = new Spring(0, 0.75, 1);
  let holding = false, vLon = 0, vLat = 0, idle = 1, lastLon = now.lon, lastLat = now.lat, spin: Spin | null = null, rest = 0, going: CountryId | null = null, aiming = false;
  let mine: CountryId | null = null, px = 0, py = 0, over = false; // the country I pointed at myself, and where the pointer is
  const tones = new Map<string, Tones>();
  const light = (id: CountryId): Tones => { const hex = records.hue(id, useStore.getState().filters), key = String(hex); let t = tones.get(key); if (!t) tones.set(key, (t = tonesOf(hex))); return t; };

  /** The country at a point of the screen: a bead first, then the land itself, then the closest small one next to it. `near` in CSS pixels. */
  const pick = (nx: number, ny: number, near: number): CountryId | null => {
    if (!maps?.ids) return null;
    touch(q, rig, nx, ny); const facing = q[1], hit = rig.lonLatAt(nx, ny), here = hit ? maps.ids[spot(hit[0], hit[1])] : 0; let best: CountryId | null = null, least = here > 0 && here < 198 ? 7 : near; if (facing < -1) return null;
    const m = rig.planet, R = now.radius, o = q;
    for (let i = 0; i < small.length; i++) {
      const x = middles[4 * i], y = middles[4 * i + 1], z = middles[4 * i + 2], X = m[0] * x + m[4] * y + m[8] * z, Y = m[1] * x + m[5] * y + m[9] * z, Z = m[2] * x + m[6] * y + m[10] * z;
      if (X * rig.eye[0] + Y * (rig.eye[1] + R) + Z * rig.eye[2] < R * R) continue; // on the far side
      rig.onScreen(o, X, Y - R, Z); const d = Math.hypot((o[0] - nx) * stage.width / 2, (o[1] - ny) * stage.height / 2); if (d < least) { least = d; best = small[i].id; }
    }
    return best ?? (here > 0 && here < 198 ? COUNTRIES[here - 1].id : null);
  };
  const point = (id: CountryId | null) => { mine = id; go.hover(id); };
  /** Everything that turns the planet by itself stops. */
  const catchIt = () => { spin = null; aiming = false; vLon = vLat = 0; };

  const turnIt = (dt: number): boolean => {
    const s = useStore.getState(); let moving = false;
    if (spin) {
      moving = true; if (!spin.step(now, dt)) { spin = null; rest = 0.15; vLon = vLat = 0; }
    } else if (rest > 0) { moving = true; rest -= dt; if (rest <= 0 && s.roulette) go.visit(s.roulette); }
    else if (holding) { if (dt > 0) { const k = Math.min(1, dt * 18); vLon += (turn(lastLon, now.lon) / dt - vLon) * k; vLat += ((now.lat - lastLat) / dt - vLat) * k; } idle = 0; }
    else if (aiming) { const a = east.step(dt), b = north.step(dt); now.lon = east.x; now.lat = north.x; moving = a || b; idle = 0; }
    else {
      const still = mine !== null || s.hover !== null || stage.calm || s.panel !== null; idle = damp(idle, still ? 0 : 1, still ? 0.12 : 0.5, dt); if (still && idle < 0.004) idle = 0;
      const drag = Math.exp(-dt * 1.25); vLon *= drag; vLat *= drag; if (Math.hypot(vLon, vLat) < 0.6) vLon = vLat = 0;
      now.lon += (vLon - IDLE * idle) * dt; const lat = now.lat + vLat * dt; now.lat = clamp(lat, -TILT, TILT); if (lat !== now.lat) vLat = 0;
      moving = idle > 0 || vLon !== 0 || vLat !== 0;
    }
    if (now.lon > 180 || now.lon < -180) { const by = now.lon > 0 ? -360 : 360; now.lon += by; if (aiming) { east.x += by; east.to += by; } if (spin) { /* counts on by itself */ now.lon -= by; } }
    lastLon = now.lon; lastLat = now.lat;
    const zooming = zoom.step(dt); if (!rig.flying) now.dist = (ORBIT.dist / ORBIT.radius) * now.radius * zoom.x;
    rig.place(); return moving || zooming;
  };

  // ---------- What the store says ----------
  const up = new Spring(0, 3.4, 0.62); let upId = 0, lit = false;
  const front = vec3();
  const wave = (seconds: number, strength: number) => { sphere(front, now.lon, now.lat); glass.send(useStore.getState().filters, front, seconds, strength); };
  const heed = () => {
    const s = useStore.getState();
    if (s.roulette && s.roulette !== going) { catchIt(); rest = 0; const [lon, lat] = PLACES[s.roulette]; if (stage.calm) { now.lon = lon; now.lat = lat; rest = 0.4; } else spin = new Spin(now, { lon, lat }, -IDLE * idle + vLon); mood.aim(light(s.roulette)); }
    if (!s.roulette && going) { spin = null; rest = 0; }
    going = s.roulette;
    if (s.hover !== mine) { // someone else points at a country: the list in the interface
      mine = null; aiming = s.hover !== null && s.view === 'planet';
      if (s.hover && aiming) { catchIt(); aiming = true; const [lon, lat] = PLACES[s.hover]; east.x = now.lon; east.v = 0; east.to = now.lon + turn(now.lon, lon); north.x = now.lat; north.v = 0; north.to = clamp(lat, -60, 60); if (stage.calm) { east.jump(east.to); north.jump(north.to); } }
    }
    const id = s.hover ? NUMBER[s.hover] : 0; if (id && id !== upId) { upId = id; up.x *= 0.3; up.v = 0; } up.to = id ? 1 : 0;
    if (stage.lead === layer || s.view === 'planet') { if (!s.roulette) mood.aim(s.hover ? light(s.hover) : null); } else if (s.country && !s.deck.length) mood.aim(light(s.country));
    stage.wake();
  };
  let filters = useStore.getState().filters, country: CountryId | null = null, ground: string | null = null;
  const off = useStore.subscribe(() => {
    const s = useStore.getState();
    if (lit && s.filters !== filters) wave(0.7, 0.35);
    filters = s.filters; heed();
  });
  gl.canvas.addEventListener('webglcontextlost', off, { once: true });

  /** The fine maps around the place I am going to. Started as soon as I choose it, so they are there long before the ground is. */
  const prepare = () => {
    const s = useStore.getState(), to = s.country ?? (s.view === 'planet' ? null : 'mine'); if (!maps || maps.busy || to === null || to === ground) return;
    ground = to; country = s.country; if (country) { const [lon, lat, half] = PLACES[country]; maps.stand(lon, lat, landingRadius(half), NUMBER[country]); if (stage.calm) maps.step(true); }
  };

  const turned = new Float32Array(9), back = vec3(), groove = new Float32Array(4), u = ball.u, w = beads.u;
  const layer: Layer = {
    update(dt) {
      const s = useStore.getState(), orbit = s.view === 'planet'; let moving = false;
      if (maps?.busy) { maps.step(stage.calm); moving = true; }
      prepare();
      if (maps?.ids && !maps.busy && s.ready && !lit) { lit = true; wave(1.35, 1.1); }
      if (orbit) { moving = turnIt(dt) || moving; if (over && !holding && !spin && !aiming && rest <= 0) { const id = pick(px, py, 12); if (id !== mine) point(id); stage.cursor(id ? 'pointer' : rig.lonLatAt(px, py) ? 'grab' : 'default'); } }
      moving = glass.update(dt) || moving; moving = up.step(dt) || moving; glass.paint(maps?.world ?? null);
      return moving;
    },
    draw() {
      const m = rig.planet, R = now.radius, v = rig.view; for (let i = 0; i < 3; i++) for (let j = 0; j < 3; j++) turned[3 * i + j] = m[4 * i + j] / R;
      const pix = 2 / (rig.proj[5] * (gl.canvas as HTMLCanvasElement).height), far = rig.eye[0] ** 2 + rig.eye[1] ** 2 + rig.eye[2] ** 2 + 2 * R * rig.eye[1];
      // The second light: from behind on the right in orbit, low over the horizon when I stand on the ground.
      const l = rig.landed; set3(back, lerp(v[0] * 0.8 - v[1] * 0.22 - v[2] * 0.3, 0.24, l), lerp(v[4] * 0.8 - v[5] * 0.22 - v[6] * 0.3, 0.2, l), lerp(v[8] * 0.8 - v[9] * 0.22 - v[10] * 0.3, -0.95, l)); normalize(back);
      ball.use();
      gl.uniformMatrix4fv(u.uViewProj, false, rig.viewProj); gl.uniformMatrix3fv(u.uTurn, false, turned); gl.uniform3fv(u.uEye, rig.eye); gl.uniform1f(u.uR, R); gl.uniform1f(u.uC, far); gl.uniform1f(u.uPix, pix);
      gl.uniform1f(u.uLimb, 1 / (2 * R * Math.sqrt(far) * pix)); gl.uniform1f(u.uSkirt, rig.landed > 0.05 ? 0.35 : pix * 4); gl.uniform1f(u.uLanded, rig.landed); gl.uniform1f(u.uStrength, mood.strength); gl.uniform1f(u.uLand, maps?.ids ? 1 : 0); gl.uniform1f(u.uReach, maps?.reach ?? 1);
      gl.uniform3fv(u.uLight, rig.light); gl.uniform3fv(u.uBack, back); gl.uniform3fv(u.uKey, mood.key); gl.uniform3fv(u.uFill, mood.fill); gl.uniform3fv(u.uRim, mood.rim);
      gl.uniform1i(u.uMine, country ? NUMBER[country] : 0); gl.uniform1i(u.uUp, upId); gl.uniform1f(u.uStep, clamp(up.x, 0, 1.3)); gl.uniform1f(u.uDisc, country && rig.landed > 0.3 && PLACES[country][2] * RAD * landingRadius(PLACES[country][2]) < DISC ? DISC : 0);
      const pitch = 0.022 / R; groove[0] = (now.lat * RAD / pitch) % 1; groove[1] = Math.sin(now.lat * RAD); groove[2] = Math.cos(now.lat * RAD); groove[3] = 1 / pitch; gl.uniform4fv(u.uGroove, groove);
      gl.uniform3fv(u.uFrom, glass.from); gl.uniform4fv(u.uFront, glass.front);
      const under = stage.quality === 1 && rig.landed > 0.2 ? 0.2 * clamp((rig.landed - 0.2) * 4) : 0; gl.uniform1f(u.uMirror, under);
      const near = maps?.near, tall = rig.eye[1] * pix; // the fine maps only where their dots are not far smaller than those of the screen
      for (let k = 0; k < 3; k++) { const n = near?.[k], fits = n && ground && ground !== 'mine' && n.size[0] > 0 && !maps!.busy && n.size[1] * R > tall * 3.5; gl.activeTexture(gl.TEXTURE1 + k); gl.bindTexture(gl.TEXTURE_2D, n?.map ?? null); gl.uniform1i(u[`uNear${k}`], 1 + k); if (n) gl.uniformMatrix3fv(u[`uAt${k}`], false, n.at); gl.uniform2f(u[`uSize${k}`], fits ? n.size[0] : 0, n?.size[1] ?? 1); }
      gl.activeTexture(gl.TEXTURE4); gl.bindTexture(gl.TEXTURE_2D, glass.glow); gl.uniform1i(u.uGlow, 4); gl.activeTexture(gl.TEXTURE5); gl.bindTexture(gl.TEXTURE_2D, band); gl.uniform1i(u.uBands, 5); gl.activeTexture(gl.TEXTURE6); gl.bindTexture(gl.TEXTURE_2D, glass.state); gl.uniform1i(u.uState, 6); gl.activeTexture(gl.TEXTURE7); gl.bindTexture(gl.TEXTURE_2D, sheet); gl.uniform1i(u.uGrain, 7);
      gl.activeTexture(gl.TEXTURE0); gl.bindTexture(gl.TEXTURE_2D, maps?.world ?? null); gl.uniform1i(u.uWorld, 0);
      gl.enable(gl.BLEND); gl.blendFunc(gl.ONE, gl.ONE_MINUS_SRC_ALPHA); gl.disable(gl.CULL_FACE);
      gl.bindVertexArray(ballShape); gl.drawElements(gl.TRIANGLES, faces.length, gl.UNSIGNED_SHORT, 0);
      const away = 1 - clamp((rig.landed - 0.25) * 4);
      if (maps?.ids && away > 0) {
        beads.use(); gl.uniformMatrix4fv(w.uViewProj, false, rig.viewProj); gl.uniformMatrix3fv(w.uTurn, false, turned); gl.uniform3fv(w.uEye, rig.eye); gl.uniform1f(w.uR, R); gl.uniform1f(w.uLeast, 3.6 * stage.scale); gl.uniform2f(w.uScreen, (gl.canvas as HTMLCanvasElement).width, (gl.canvas as HTMLCanvasElement).height);
        gl.uniform1i(w.uUp, upId); gl.uniform1f(w.uStep, clamp(up.x, 0, 1.3)); gl.uniform1f(w.uAway, away); gl.uniform3fv(w.uFrom, glass.from); gl.uniform4fv(w.uFront, glass.front); gl.uniform1i(w.uState, 6);
        gl.disable(gl.DEPTH_TEST); gl.bindVertexArray(beadShape); gl.drawArraysInstanced(gl.TRIANGLE_STRIP, 0, 4, small.length); gl.enable(gl.DEPTH_TEST);
      }
      gl.bindVertexArray(null); gl.disable(gl.BLEND); gl.enable(gl.CULL_FACE);
    },
    touch(e: Touch) {
      px = e.nx; py = e.ny;
      if (e.type === 'move') over = !e.finger;
      else if (e.type === 'leave') { over = false; if (mine) point(null); }
      else if (e.type === 'down') { if (going) go.home(); catchIt(); touch(q, rig, e.nx, e.ny); placeAt(held, rig, q); holding = true; lastLon = now.lon; lastLat = now.lat; }
      else if (e.type === 'drag') { if (!holding) return; if (mine) point(null); over = false; stage.cursor('grabbing'); touch(q, rig, e.nx, e.ny); follow(now, held, q); rig.place(); }
      else if (e.type === 'pinch') { zoom.to = clamp(zoom.to / e.scale, 0.62, 1.15); zoom.x = zoom.to; touch(q, rig, e.nx, e.ny); placeAt(held, rig, q); }
      else if (e.type === 'up') { holding = false; over = !e.finger; if (!e.vx && !e.vy) vLon = vLat = 0; vLon = clamp(vLon, -420, 420); vLat = clamp(vLat, -260, 260); }
      else if (e.type === 'tap') { const id = pick(e.nx, e.ny, e.finger ? 26 : 16); if (id) { mine = null; go.visit(id); } }
      else if (e.type === 'wheel') zoom.to = clamp(zoom.to * Math.exp(e.dy * 0.0011) / e.scale, 0.62, 1.15);
      stage.wake();
    },
  };
  return layer;
}
