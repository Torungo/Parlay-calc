/**
 * The planet: a record pressed as a ball, black where there is water, colored vinyl where there is land. It is the first thing I see, the ground
 * I fall to, and what the crate stands on. All of that is one picture, drawn by one shader; this file turns the ball, listens to the pointer and
 * hands over the numbers.
 */
import { COUNTRIES } from '@shared/countries';
import { GENRES, type CountryId } from '@shared/types';
import { PLACES } from '../core/director';
import { displayReady } from '../core/fit';
import { buffer, program, programSoon, type Program } from '../core/gl';
import { clamp, damp, ease, lerp, normalize, RAD, set3, smooth, Spring, turn, vec3 } from '../core/math';
import type { Tones } from '../core/mood';
import { landingRadius, ORBIT, sphere } from '../core/rig';
import type { Layer, Stage, Touch } from '../core/stage';
import { go, useStore } from '../core/store';
import * as records from '../records';
import { bands, clouds, label } from './bands';
import { Glass, tonesOf } from './glass';
import { decode, type Land } from './land';
import file from './land.bin?url';
import { drawers, Maps } from './maps';
import { follow, placeAt, Spin, touch, TILT } from './motion';
import { spot } from './raster';
import { BALL_V, ballF, DROP_F, DROP_V, REST_F } from './shader';

/** Degrees per second when nobody touches it. */
const IDLE = 3.2;
/** Countries whose half width is less than this many degrees get a drop, and so do those that are only scattered islands. */
const TINY = 0.62;
/** The round piece I stand on in a country that is smaller than the crate, in units. */
const DISC = 2.3;
/** How far above the horizon the picture goes when I stand on the ground, as a slope. Higher up its glow is gone, and black costs nothing if nobody paints it. */
const SKY = 0.1;
/** How far a country rises when I point at it, in radii. */
const RISE = 0.017;
const NUMBER: Record<CountryId, number> = Object.fromEntries(COUNTRIES.map((c, i) => [c.id, i + 1]));

let land: Promise<Land> | null = null;
/** The land is part of the site, but the ball does not wait for it. */
const load = (): Promise<Land> => (land ??= fetch(file).then((r) => { if (!r.ok || !r.body) throw new Error(`land: ${r.status}`); return new Response(r.body.pipeThrough(new DecompressionStream('gzip'))).arrayBuffer(); }).then(decode).catch((e) => { land = null; throw e; }));

export function createPlanet(stage: Stage): Layer {
  const { gl, rig, mood, canvas, calm } = stage, get = useStore.getState;
  // The ball first, the rest is compiled beside the page while I look at it.
  const ball = program(gl, BALL_V, ballF('orbit')), fall = programSoon(gl, BALL_V, ballF('fall')), store = programSoon(gl, BALL_V, ballF('ground')), relight = programSoon(gl, BALL_V, REST_F), drops = program(gl, DROP_V, DROP_F), glass = new Glass(gl, calm), band = bands(gl), cloud = clouds(gl), paper = gl.createTexture()!; label(gl, paper, false); let printed = false;
  let maps: Maps | null = null; const by = drawers(gl);
  const fetchLand = (): void => void load().then((l) => { if (!gl.isContextLost()) { maps = new Maps(gl, l, Math.min(screen.width, screen.height) < 700, by); stage.wake(); } }, () => window.addEventListener('online', fetchLand, { once: true }));
  fetchLand();

  // ---------- Shapes ----------
  const RINGS = [...Array.from({ length: 21 }, (_, i) => i / 20), 2], TURNS = 256, net = new Float32Array(RINGS.length * (TURNS + 1) * 2), faces = new Uint16Array((RINGS.length - 1) * TURNS * 6);
  RINGS.forEach((r, i) => { for (let j = 0; j <= TURNS; j++) net.set([r, j / TURNS], (i * (TURNS + 1) + j) * 2); });
  for (let i = 0, k = 0; i < RINGS.length - 1; i++) for (let j = 0; j < TURNS; j++) { const a = i * (TURNS + 1) + j, b = a + TURNS + 1; for (const v of [a, b, a + 1, a + 1, b, b + 1]) faces[k++] = v; }
  const ballShape = gl.createVertexArray()!; gl.bindVertexArray(ballShape); buffer(gl, net); gl.enableVertexAttribArray(0); gl.vertexAttribPointer(0, 2, gl.FLOAT, false, 0, 0); buffer(gl, faces, gl.ELEMENT_ARRAY_BUFFER);
  const small = COUNTRIES.filter((c) => c.dot || PLACES[c.id][2] < TINY), at = [0, 0, 0];
  const middles = Float32Array.from(small.flatMap((c) => { sphere(at, PLACES[c.id][0], PLACES[c.id][1]); return [...at, NUMBER[c.id]]; }));
  const dropShape = gl.createVertexArray()!; gl.bindVertexArray(dropShape); buffer(gl, middles); gl.enableVertexAttribArray(drops.a.aAt); gl.vertexAttribPointer(drops.a.aAt, 4, gl.FLOAT, false, 0, 0); gl.vertexAttribDivisor(drops.a.aAt, 1); gl.bindVertexArray(null);

  // ---------- Pointing ----------
  const now = rig.now, q = vec3(), seen = vec3(); let px = 0, py = 0, over = false, mine: CountryId | null = null; // where the pointer is, and the country I pointed at myself
  /** The country at a point of the screen: a drop first, then the land itself, then the closest small one next to it. `near` in CSS pixels. */
  const pick = (nx: number, ny: number, near: number): CountryId | null => {
    if (!maps?.ids) return null;
    const hit = rig.lonLatAt(nx, ny), id = hit ? maps.ids[spot(hit[0], hit[1])] : 0, here = id > 0 && id <= COUNTRIES.length ? COUNTRIES[id - 1].id : null, m = rig.planet, R = now.radius; let best: CountryId | null = null, least = here ? 7 : near;
    for (let i = 0; i < small.length; i++) {
      const x = middles[4 * i], y = middles[4 * i + 1], z = middles[4 * i + 2], X = m[0] * x + m[4] * y + m[8] * z, Y = m[1] * x + m[5] * y + m[9] * z, Z = m[2] * x + m[6] * y + m[10] * z;
      if (X * rig.eye[0] + Y * (rig.eye[1] + R) + Z * rig.eye[2] < R * R) continue; // on the far side
      rig.onScreen(seen, X, Y - R, Z); const d = Math.hypot((seen[0] - nx) * stage.width / 2, (seen[1] - ny) * stage.height / 2); if (d < least) { least = d; best = small[i].id; }
    }
    return best ?? here;
  };
  const point = (id: CountryId | null) => { mine = id; go.hover(id); };
  /** The country I point at stands out of the record; the one I pointed at before sinks back while the next one rises. */
  const lifts = [0, 1].map(() => ({ id: 0, by: new Spring(0, 3.6, 0.66) })), up = new Int32Array(2), step = new Float32Array(2), caps = new Float32Array(8), aside = new Spring(0, 2.4, 1);
  const lift = (id: number) => {
    const [a, b] = lifts; aside.to = id ? 1 : 0; if (id === a.id) { a.by.to = id ? 1 : 0; return; }
    if (!id) { a.by.to = 0; return; }
    if (b.id !== id) { b.id = id; b.by.jump(0); } b.by.to = 1; a.by.to = 0; lifts.reverse();
    lifts.forEach((l, k) => { if (!l.id) return; const [lon, lat] = PLACES[COUNTRIES[l.id - 1].id]; sphere(caps, lon, lat, 4 * k); caps[4 * k + 3] = (maps?.spread(l.id, caps[4 * k], caps[4 * k + 1], caps[4 * k + 2]) ?? 1) - 0.03; });
  };

  // ---------- Turning ----------
  const zoom = new Spring(1, 1.6, 1), held = { lon: 0, lat: 0 }, east = new Spring(0, 0.8, 1), north = new Spring(0, 0.8, 1);
  let holding = false, vLon = 0, vLat = 0, idle = 1, lastLon = now.lon, lastLat = now.lat, spin: Spin | null = null, rest = 0, going: CountryId | null = null, aiming = false, fast = 0;
  /** Everything that turns the planet by itself stops. */
  const catchIt = () => { spin = null; aiming = false; rest = 0; vLon = vLat = 0; };
  const turnIt = (dt: number): boolean => {
    const s = get(); let moving = true;
    if (spin) { if (!spin.step(now, dt)) { spin = null; rest = 0.15; vLon = vLat = 0; } }
    else if (rest > 0) { rest -= dt; if (rest <= 0 && s.roulette) { go.visit(s.roulette); return true; } }
    else if (holding) { if (dt > 0) { const k = Math.min(1, dt * 18); vLon += (turn(lastLon, now.lon) / dt - vLon) * k; vLat += ((now.lat - lastLat) / dt - vLat) * k; } idle = 0; moving = false; }
    else if (aiming) { const a = east.step(dt), b = north.step(dt); now.lon = east.x; now.lat = north.x; moving = a || b; idle = 0; }
    else {
      const still = s.hover !== null || calm; idle = damp(idle, still ? 0 : 1, still ? 0.12 : 0.5, dt); if (still && idle < 0.004) idle = 0;
      const drag = Math.exp(-dt * 1.25); vLon *= drag; vLat *= drag; if (Math.hypot(vLon, vLat) < 0.6) vLon = vLat = 0;
      now.lon += (vLon - IDLE * idle) * dt; const lat = now.lat + vLat * dt; now.lat = clamp(lat, -TILT, TILT); if (lat !== now.lat) vLat = 0;
      moving = idle > 0 || vLon !== 0 || vLat !== 0; if (Math.abs(now.lon) > 180) now.lon -= Math.sign(now.lon) * 360;
    }
    const rate = dt > 0 ? Math.abs(turn(lastLon, now.lon)) / dt : 0; fast = calm ? 0 : dt > 0 ? damp(fast, rate, 0.02, dt) : fast; if (fast < 1) fast = 0;
    lastLon = now.lon; lastLat = now.lat;
    const zooming = zoom.step(dt); if (!rig.flying) now.dist = (ORBIT.dist / ORBIT.radius) * now.radius * zoom.x;
    rig.place(); return moving || zooming || fast > 0;
  };

  // ---------- What the store says ----------
  const tones = new Map<number | null, Tones>(), shine = (hex: number | null): Tones => { let t = tones.get(hex); if (!t) tones.set(hex, (t = tonesOf(hex))); return t; };
  const light = (id: CountryId): Tones => shine(records.hue(id, get().filters));
  const front = vec3(), wave = (seconds: number, strength: number) => { sphere(front, now.lon, now.lat); glass.send(get().filters, front, seconds, strength); };
  let lit = false, filters = get().filters;
  const heed = () => {
    const s = get(), orbit = s.view === 'planet';
    if (lit && s.filters !== filters) wave(calm ? 0.4 : 0.7, 0.45); filters = s.filters;
    if (s.roulette && s.roulette !== going) { // a surprise: spin, stop there, fall
      const v = vLon - IDLE * idle; catchIt(); const [lon, lat] = PLACES[s.roulette]; if (calm) { now.lon = lon; now.lat = lat; rest = 0.4; } else spin = new Spin(now, { lon, lat }, v);
    } else if (!s.roulette && going) { spin = null; rest = 0; }
    going = s.roulette;
    if (s.hover !== mine) { // someone else points at a country, the search in the interface: turn it to me
      mine = null; aiming = false;
      if (s.hover && orbit) { catchIt(); aiming = true; const [lon, lat] = PLACES[s.hover]; east.x = now.lon; east.v = 0; east.to = now.lon + turn(now.lon, lon); north.x = now.lat; north.v = 0; north.to = clamp(lat, -60, 60); if (calm) { east.jump(east.to); north.jump(north.to); } }
    }
    lift(orbit && s.hover ? NUMBER[s.hover] : 0);
    if (!orbit) { holding = false; over = false; zoom.jump(1); }
    // The room takes the color of what I look at. At a crate the covers give it, as soon as there are any.
    if (orbit) mood.aim(s.hover ? light(s.hover) : s.roulette ? light(s.roulette) : s.filters.genre !== null ? shine(GENRES[s.filters.genre].hue) : null, s.hover ? 0.9 : undefined); else if (s.country && !s.deck.length) mood.aim(light(s.country));
  };
  const off = useStore.subscribe(heed); canvas.addEventListener('webglcontextlost', off, { once: true });

  /** The fine maps around the place I am going to: from orbit when I have pointed at it for a moment or it is chosen, from another country once I am more than halfway there. */
  let ground: CountryId | null = null, wish: CountryId | null = null, since = 0;
  const prepare = (dt: number) => {
    const s = get(), to = s.country ?? s.roulette ?? (rig.landed < 0.1 ? s.hover : null); if (to !== wish) { wish = to; since = 0; } since += dt;
    if (!maps?.ready || !to || to === ground || (to === s.hover && since < 0.14)) return;
    const [lon, lat, half] = PLACES[to]; if (ground && rig.landed > 0.5) { const [l, p] = PLACES[ground], away = (a: number, b: number) => Math.hypot(turn(now.lon, a) * Math.cos(b * RAD), now.lat - b); if (away(lon, lat) > away(l, p)) return; }
    ground = to; maps.stand(lon, lat, landingRadius(half)); if (calm) maps.step(true);
  };

  // ---------- The lamp ----------
  let dawn = get().view === 'planet' ? 0 : 1; const lamp = vec3(), back = vec3();
  /** When the page opens the lamp is swung over the record: the bright line comes from the left edge to its place. After that it stands still. */
  const shineOn = (l: number) => {
    const v = rig.view, L = rig.light, a = calm ? 0 : -1.5 * (1 - ease.outBack(dawn, 0.7)), c = Math.cos(a), s = Math.sin(a), x = v[1], y = v[5], z = v[9], k = (x * L[0] + y * L[1] + z * L[2]) * (1 - c);
    set3(lamp, L[0] * c + (y * L[2] - z * L[1]) * s + x * k, L[1] * c + (z * L[0] - x * L[2]) * s + y * k, L[2] * c + (x * L[1] - y * L[0]) * s + z * k);
    // The second light: from behind on the right in orbit, low over the horizon when I stand on the ground.
    set3(back, lerp(v[0] * 0.8 - v[1] * 0.22 - v[2] * 0.3, 0.24, l), lerp(v[4] * 0.8 - v[5] * 0.22 - v[6] * 0.3, 0.2, l), lerp(v[8] * 0.8 - v[9] * 0.22 - v[10] * 0.3, -0.95, l)); normalize(back);
  };

  const turned = new Float32Array(9), groove = new Float32Array(4), rise = new Float32Array(2), w = drops.u; drops.use(); gl.uniform1i(w.uState, 6);
  /** Which texture unit each picture has, in every program that draws the ball. */
  const known = new Map<Program, (WebGLUniformLocation | null)[]>(), units = ['uWorld', 'uNear0', 'uNear1', 'uNear2', 'uGlow', 'uBands', 'uState', 'uGrain', 'uDrawn', 'uLabel'];
  const ready = (p: Program): Program => { p.use(); if (!known.has(p)) { known.set(p, [0, 1, 2].flatMap((k) => [p.u[`uAt${k}`], p.u[`uSize${k}`]])); units.forEach((n, unit) => gl.uniform1i(p.u[n], unit)); } return p; };
  const bind = (unit: number, t: WebGLTexture | null) => { gl.activeTexture(gl.TEXTURE0 + unit); gl.bindTexture(gl.TEXTURE_2D, t); };
  const cover = () => { gl.disable(gl.CULL_FACE); gl.bindVertexArray(ballShape); gl.drawElements(gl.TRIANGLES, faces.length, gl.UNSIGNED_SHORT, 0); gl.bindVertexArray(null); gl.enable(gl.CULL_FACE); };
  /** Hands everything to one of the programs that draw the ball. `l`: 0 in orbit, 1 on the ground, a little before the camera is quite there. */
  const paint = (p: Program, l: number) => {
    const { u } = p, near = known.get(p)!, R = now.radius, eye = rig.eye, pix = 2 / (rig.proj[5] * canvas.height), far = eye[0] ** 2 + eye[1] ** 2 + eye[2] ** 2 + 2 * R * eye[1], there = maps?.ready ? maps : null, place = ground && get().country === ground ? PLACES[ground] : null, lat = now.lat * RAD, pitch = 0.022 / R;
    shineOn(l);
    gl.uniformMatrix4fv(u.uViewProj, false, rig.viewProj); gl.uniformMatrix3fv(u.uTurn, false, turned); gl.uniform3fv(u.uEye, eye); gl.uniform1f(u.uR, R); gl.uniform1f(u.uC, far); gl.uniform1f(u.uPix, pix); gl.uniform1f(u.uLimb, 1 / (2 * R * Math.sqrt(far) * pix)); gl.uniform1f(u.uSkirt, l > 0.05 ? SKY : pix * 4);
    gl.uniform3fv(u.uLight, lamp); gl.uniform3fv(u.uBack, back); gl.uniform3fv(u.uKey, mood.key); gl.uniform3fv(u.uRim, mood.rim); gl.uniform1f(u.uStrength, mood.strength); gl.uniform1f(u.uOn, smooth(0, 0.35, dawn));
    gl.uniform1f(u.uLanded, l); gl.uniform1f(u.uLand, there ? 1 : 0); gl.uniform1f(u.uReach, there?.reach ?? 1); gl.uniform1i(u.uMine, place ? NUMBER[ground!] : 0); gl.uniform1f(u.uDisc, place && l > 0.3 && place[2] * RAD * landingRadius(place[2]) < DISC ? DISC * smooth(0.3, 0.9, l) : 0);
    groove[0] = (lat / pitch) % 1; groove[1] = Math.sin(lat); groove[2] = Math.cos(lat); groove[3] = 1 / pitch; gl.uniform4fv(u.uGroove, groove);
    gl.uniform3fv(u.uFrom, glass.from); gl.uniform4fv(u.uFront, glass.front); gl.uniform2iv(u.uUp, up); gl.uniform2fv(u.uStep, step); gl.uniform1f(u.uAside, aside.x);
    for (let k = 0; k < 2; k++) rise[k] = stage.quality && step[k] > 0.004 && !calm ? RISE * step[k] : 0; gl.uniform2fv(u.uRise, rise); gl.uniform4fv(u.uCap, caps); gl.uniform1f(u.uFast, smooth(90, 330, fast));
    gl.uniform1f(u.uMirror, stage.quality && rig.landed > 0.2 ? 0.2 * clamp((l - 0.25) * 3) : 0);
    // The fine maps, unless I am so high that a pixel covers more than they can measure.
    for (let k = 0; k < 3; k++) { const n = there?.near[k]; bind(1 + k, n?.map ?? null); if (n) gl.uniformMatrix3fv(near[2 * k], false, n.at); gl.uniform2f(near[2 * k + 1], n && n.size[1] * R > eye[1] * pix * 3.5 ? n.size[0] : 0, n?.size[1] ?? 1); }
    bind(4, glass.glow); bind(5, band); bind(6, glass.state); bind(7, cloud); bind(8, glass.drawn); bind(9, paper); bind(0, there?.world ?? null);
  };

  // ---------- Standing still ----------
  // In front of a crate the camera rests, and only the light of the room changes. So the ground is worked out once, as numbers that do not depend on
  // that light, and only lit again for every frame.
  const floats = gl.getExtension('EXT_color_buffer_float') ?? gl.getExtension('EXT_color_buffer_half_float'), kept = floats ? [gl.createTexture()!, gl.createTexture()!] : null, keptIn = gl.createFramebuffer()!, looked = new Float32Array(16);
  let keptWide = 0, keptHigh = 0, keptAt: CountryId | null = null, keptVersion = -1, keptQuality = -1, stood = 0;
  /** Whether the ground of this frame is in the pictures. Works it out when the camera has not moved for a moment and the fine maps are done. */
  const rested = (l: number): boolean => {
    let same = l === 1 && !rig.flying && !maps?.busy; const v = rig.viewProj; for (let i = 0; i < 16; i++) if (v[i] !== looked[i]) { same = false; looked[i] = v[i]; }
    if (!same || !kept || !maps?.ready || !store.ready() || !relight.ready()) { stood = 0; return false; }
    const at = get().country, fits = canvas.width === keptWide && canvas.height === keptHigh; if (stood > 1 && fits && at === keptAt && glass.version === keptVersion && stage.quality === keptQuality) return true; if (++stood < 2) return false;
    if (!fits) { keptWide = canvas.width; keptHigh = canvas.height; for (const t of kept) { gl.bindTexture(gl.TEXTURE_2D, t); gl.texImage2D(gl.TEXTURE_2D, 0, gl.RGBA16F, keptWide, keptHigh, 0, gl.RGBA, gl.HALF_FLOAT, null); for (const [k, x] of [[gl.TEXTURE_MIN_FILTER, gl.NEAREST], [gl.TEXTURE_MAG_FILTER, gl.NEAREST]]) gl.texParameteri(gl.TEXTURE_2D, k, x); } }
    paint(ready(store.get()), 1); for (const unit of [10, 11]) bind(unit, null);
    gl.bindFramebuffer(gl.FRAMEBUFFER, keptIn); kept.forEach((t, k) => gl.framebufferTexture2D(gl.FRAMEBUFFER, gl.COLOR_ATTACHMENT0 + k, gl.TEXTURE_2D, t, 0)); gl.drawBuffers([gl.COLOR_ATTACHMENT0, gl.COLOR_ATTACHMENT1]); gl.disable(gl.DEPTH_TEST); cover(); gl.enable(gl.DEPTH_TEST); gl.bindFramebuffer(gl.FRAMEBUFFER, null);
    keptAt = at; keptVersion = glass.version; keptQuality = stage.quality; stood = 2; return true;
  };
  const again = () => {
    const p = relight.get(), { u } = p; p.use(); gl.uniformMatrix4fv(u.uViewProj, false, rig.viewProj); gl.uniform3fv(u.uEye, rig.eye); gl.uniform1f(u.uR, now.radius); gl.uniform1f(u.uSkirt, SKY); gl.uniform3fv(u.uKey, mood.key); gl.uniform3fv(u.uRim, mood.rim); gl.uniform1f(u.uStrength, mood.strength);
    bind(10, kept![0]); bind(11, kept![1]); gl.uniform1i(u.uMix, 10); gl.uniform1i(u.uRest, 11); gl.enable(gl.BLEND); gl.blendFunc(gl.ONE, gl.ONE_MINUS_SRC_ALPHA); cover(); gl.disable(gl.BLEND); gl.activeTexture(gl.TEXTURE0);
  };

  return {
    update(dt) {
      const s = get(), orbit = s.view === 'planet'; let moving = false;
      prepare(dt); if (maps?.busy) { maps.step(calm); if (!maps.ready) maps.step(); moving = true; } // two slices per frame while the page opens
      if (!printed && displayReady()) { printed = true; label(gl, paper, true); }
      if (dawn < 1) { dawn = Math.min(1, dawn + dt / (calm ? 0.4 : 1.15)); moving = true; }
      if (maps?.ready && s.ready && !lit) { lit = true; wave(calm ? 0.6 : 1.25, 1.15); }
      if (orbit) { moving = turnIt(dt) || moving; if (over && !holding && !spin && !aiming && rest <= 0 && maps?.ready) { const id = pick(px, py, 12); if (id !== mine) point(id); stage.cursor(id ? 'pointer' : rig.lonLatAt(px, py) ? 'grab' : 'default'); } } else { fast = 0; if (kept && maps?.ready && !rig.flying && rig.landed >= 0.8 && stood < 2) moving = true; } // until the ground is kept
      for (let k = 0; k < 2; k++) { const l = lifts[k]; moving = l.by.step(dt) || moving; up[k] = l.id; step[k] = clamp(l.by.x, 0, 1.3); } moving = aside.step(dt) || moving;
      moving = glass.update(dt) || moving; glass.paint(maps?.ready ? maps.world : null, up, step, aside.x, fast > 60 ? (fast / 60) * 1.6 / 360 : 0);
      return moving;
    },
    draw() {
      const m = rig.planet, R = now.radius, eye = rig.eye, l = clamp(rig.landed / 0.8), there = maps?.ready ? maps : null, orbit = !rig.flying && get().view === 'planet'; for (let i = 0; i < 3; i++) for (let j = 0; j < 3; j++) turned[3 * i + j] = m[4 * i + j] / R;
      if (rested(l)) { again(); return; }
      paint(ready(orbit ? ball : fall.get()), l); gl.enable(gl.BLEND); gl.blendFunc(gl.ONE, gl.ONE_MINUS_SRC_ALPHA); cover();
      const away = (1 - clamp((l - 0.25) * 4)) * (1 - smooth(90, 330, fast));
      if (there && away > 0) {
        drops.use(); gl.uniformMatrix4fv(w.uViewProj, false, rig.viewProj); gl.uniformMatrix3fv(w.uTurn, false, turned); gl.uniform3fv(w.uEye, eye); gl.uniform1f(w.uR, R); gl.uniform1f(w.uLeast, 3.6 * stage.scale); gl.uniform2f(w.uScreen, canvas.width, canvas.height);
        gl.uniform2iv(w.uUp, up); gl.uniform2fv(w.uStep, step); gl.uniform1f(w.uAside, aside.x); gl.uniform1f(w.uAway, away); gl.uniform3fv(w.uFrom, glass.from); gl.uniform4fv(w.uFront, glass.front);
        gl.disable(gl.CULL_FACE); gl.disable(gl.DEPTH_TEST); gl.bindVertexArray(dropShape); gl.drawArraysInstanced(gl.TRIANGLE_STRIP, 0, 4, small.length); gl.enable(gl.DEPTH_TEST); gl.enable(gl.CULL_FACE); gl.bindVertexArray(null);
      }
      gl.disable(gl.BLEND);
    },
    touch(e: Touch) {
      px = e.nx; py = e.ny;
      if (e.type === 'move') over = !e.finger;
      else if (e.type === 'leave') { over = false; if (mine) point(null); }
      else if (e.type === 'down') { if (going) go.home(); catchIt(); touch(q, rig, e.nx, e.ny); placeAt(held, rig, q); holding = true; lastLon = now.lon; lastLat = now.lat; }
      else if (e.type === 'drag') { if (!holding) return; if (mine) point(null); over = false; stage.cursor('grabbing'); touch(q, rig, e.nx, e.ny); follow(now, held, q); rig.place(); }
      else if (e.type === 'pinch') { zoom.to = zoom.x = clamp(zoom.to / e.scale, 0.62, 1.15); touch(q, rig, e.nx, e.ny); placeAt(held, rig, q); }
      else if (e.type === 'up') { holding = false; over = !e.finger; if (calm || (!e.vx && !e.vy)) vLon = vLat = 0; vLon = clamp(vLon, -420, 420); vLat = clamp(vLat, -260, 260); }
      else if (e.type === 'tap') { const id = pick(e.nx, e.ny, e.finger ? 26 : 16); if (id) { mine = null; go.visit(id); } }
      else if (e.type === 'wheel') zoom.to = clamp(zoom.to * Math.exp(e.dy * 0.0011) / e.scale, 0.62, 1.15);
    },
  };
}
