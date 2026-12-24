// Only for measuring: puts the test build into this empty page, with made-up records, and has a few ways to time it.
const here = new URL('./', import.meta.url).href, wait = (ms) => new Promise((r) => setTimeout(r, ms));
const W = window.Worker; window.Worker = class extends W { constructor(u, o) { super(URL.createObjectURL(new Blob([`import ${JSON.stringify(String(u))};`], { type: 'text/javascript' })), { ...o, type: 'module' }); } };
const ids = 'AF AL DZ AD AO AG AR AM AU AT AZ BS BH BD BB BY BE BZ BJ BT BO BA BW BR BN BG BF BI KH CM CA CV CF TD CL CN CO KM CG CR HR CU CY CZ DK DJ DM DO CD EC EG SV GQ ER EE SZ ET FJ FI FR GA GM GE DE GH GR GD GT GN GW GY HT HN HU IS IN ID IR IQ IE IL IT CI JM JP JO KZ KE KI XK KW KG LA LV LB LS LR LY LI LT LU MG MW MY MV ML MT MH MR MU MX FM MD MC MN ME MA MZ MM NA NR NP NL NZ NI NE NG KP MK NO OM PK PW PS PA PG PY PE PH PL PT QA RO RU RW KN LC VC WS SM ST SA SN RS SC SL SG SK SI SB SO ZA KR SS ES LK SD SR SE CH SY TW TJ TZ TH TL TG TO TT TN TR TM TV UG UA AE GB US UY UZ VU VA VE VN YE ZM ZW'.split(' ');
const hues = [0xf0602c, 0x3f86e0, 0xe83a5f, 0xc9402c, 0x46a84a, 0xdb9a36, 0x1fa79c, 0xf0c72e, 0x46c5e2], real = window.fetch.bind(window);
window.fetch = async (u, o) => {
  const s = String(u); if (!s.includes('records/')) return real(u, o); if (window.realRecords) return real(window.realRecords + s.split('records/').pop(), o);
  const json = (v) => new Response(JSON.stringify(v), { headers: { 'content-type': 'application/json' } });
  if (s.endsWith('index.json')) return json({ source: 'SPEED TEST', made: '2026-12-24', countries: Object.fromEntries(ids.map((id, i) => [id, { cells: Array.from({ length: 128 }, (_, k) => k % 8 ? 9 : 40 + i * 30), hue: hues[i % 9] }])) });
  if (s.includes('.tracks')) return json({});
  const n = 300, a = (f) => Array.from({ length: n }, (_, i) => f(i)), code = s.split('/').pop().charCodeAt(0) * 1000 + s.split('/').pop().charCodeAt(1) * 300;
  return json({ id: a((i) => code * 1000 + i + 1), artist: a((i) => 'Speed Test ' + (code + i)), title: a((i) => 'Nothing at all ' + (code * 7 + i)), year: a((i) => 1960 + i % 30), place: a(() => 0), genres: a((i) => 1 << i % 9), label: a(() => 0), catno: a(() => 0), kind: a(() => 'LP'), video: a(() => 0), spare: a(() => 0) });
};
const px = new Uint8Array(4), r1 = (x) => +x.toFixed(1), r2 = (x) => +x.toFixed(2);
export const bench = {
  async load(scale = 1.25) {
    Object.defineProperty(window, 'devicePixelRatio', { value: scale, configurable: true });
    const page = await (await real(here + 'index.html')).text(), js = /assets\/index-[\w-]+\.js/.exec(page)[0], css = /assets\/index-[\w-]+\.css/.exec(page)[0];
    document.head.innerHTML = ''; document.body.innerHTML = '<div id="root"></div>';
    const l = document.createElement('link'); l.rel = 'stylesheet'; l.crossOrigin = ''; l.href = here + css; document.head.append(l); await new Promise((r, no) => { l.onload = r; l.onerror = no; });
    const t = performance.now(); await import(here + js); for (let i = 0; i < 400 && !(window.wc && wc.get().ready); i++) await wait(25);
    const { gl } = wc.stage; bench.gl = gl; bench.read = () => gl.readPixels(0, 0, 1, 1, gl.RGBA, gl.UNSIGNED_BYTE, px); return { ms: Math.round(performance.now() - t), canvas: [gl.drawingBufferWidth, gl.drawingBufferHeight] };
  },
  /** Milliseconds per frame when they come one after the other without a pause: [all, script]. */
  cost(n = 80) { const { stage } = wc; bench.read(); let cpu = 0; const t = performance.now(); for (let i = 0; i < n; i++) { const a = performance.now(); stage.update(1 / 120, i / 120); stage.draw(); cpu += performance.now() - a; } bench.read(); return [r2((performance.now() - t) / n), r2(cpu / n)]; },
  /** Only one layer. 0: planet, 1: crate, -1: none. */
  solo(k, n) { const { stage } = wc, all = stage.layers; stage.layers = k < 0 ? [] : [all[k]]; const r = bench.cost(n); stage.layers = all; return r; },
  tick: () => new Promise((r) => { const m = new MessageChannel(); m.port1.onmessage = r; m.port2.postMessage(0); }),
  /** Frame after frame, each waited for: script and whole time. Also says which single calls took long. */
  async film(n = 120, slow = 0) {
    const { stage } = wc, { gl } = bench, all = [], cpu = [], log = []; let frame = 0;
    if (slow) for (const k of ['drawArrays', 'drawArraysInstanced', 'drawElements', 'texSubImage3D', 'texSubImage2D', 'texImage2D', 'texStorage2D', 'texStorage3D', 'generateMipmap', 'clear', 'blitFramebuffer', 'useProgram', 'getProgramParameter']) { const f = Object.getPrototypeOf(gl)[k]; gl[k] = (...a) => { const t = performance.now(), r = f.apply(gl, a), c = performance.now(), fb = gl.getParameter(gl.FRAMEBUFFER_BINDING); if (fb) gl.bindFramebuffer(gl.FRAMEBUFFER, null); bench.read(); if (fb) gl.bindFramebuffer(gl.FRAMEBUFFER, fb); const e = performance.now(); if (e - t > slow) log.push([frame, k, r1(c - t), r1(e - t), a.filter((x) => typeof x === 'number').slice(0, 7).join(',')]); return r; }; }
    for (; frame < n; frame++) { bench.read(); const a = performance.now(); stage.update(1 / 60, frame / 60); stage.draw(); const c = performance.now(); bench.read(); all.push(Math.round(performance.now() - a)); cpu.push(Math.round(c - a)); await bench.tick(); }
    if (slow) for (const k of Object.keys(gl)) if (typeof gl[k] === 'function') delete gl[k];
    return { all: all.join(' '), cpu: cpu.join(' '), log };
  },
  /** Which single calls to the graphics card, or which part of a frame, made the page wait. */
  async waits(n = 120, slow = 8) {
    const { stage } = wc, { gl } = bench, P = Object.getPrototypeOf(gl), log = [], all = []; let frame = 0;
    for (const k of Object.getOwnPropertyNames(P)) { const d = Object.getOwnPropertyDescriptor(P, k); if (typeof d.value !== 'function' || k === 'constructor') continue; const f = d.value; gl[k] = (...a) => { const t = performance.now(), r = f.apply(gl, a), e = performance.now() - t; if (e > slow) log.push([frame, k, r1(e), a.filter((x) => typeof x === 'number' || typeof x === 'string').slice(0, 5).join(',')]); return r; }; }
    for (; frame < n; frame++) { const a = performance.now(); stage.update(1 / 60, frame / 60); const b = performance.now(); stage.draw(); const c = performance.now(); if (c - a > slow) log.push([frame, 'frame', r1(b - a), r1(c - b)]); all.push(Math.round(c - a)); await bench.tick(); await wait(Math.max(0, 14 - (performance.now() - a))); }
    for (const k of Object.keys(gl)) if (typeof gl[k] === 'function') delete gl[k];
    return { all: all.join(' '), log };
  },
  /** What one flip costs the page besides the picture: [script, style and layout], and what a moment in the middle of the change costs. */
  async words(n = 24, step = () => wc.go.flip(1)) {
    const out = []; for (let i = 0; i < n; i++) { const a = performance.now(); step(); await bench.tick(); await bench.tick(); const b = performance.now(); document.body.offsetHeight; const c = performance.now(); await wc.run(0.1, false); const d = performance.now(); document.body.offsetHeight; const e = performance.now(); out.push([b - a, c - b, e - d]); await wc.run(0.6, false); await wait(60); }
    const mid = (k) => { const s = out.map((x) => x[k]).sort((x, y) => x - y); return [r1(s[s.length >> 1]), r1(s[s.length - 1])]; }; return { script: mid(0), layout: mid(1), moving: mid(2) };
  },
  async states() {
    const { go, run, get } = wc, o = {}; await run(3); o.empty = bench.solo(-1); o.orbit = bench.cost(); go.visit('GH'); await wait(400); await run(5); await wait(500); await run(1); o.crate = bench.cost(); o.planet = bench.solo(0); o.sleeves = bench.solo(1);
    go.pull(); await wait(400); await run(3); o.record = bench.cost(); go.putBack(); await run(2); go.wall(); await wait(400); await run(3); o.wall = bench.cost(); go.wall(); await run(2); o.view = [get().view, get().deck.length]; return o;
  },
};
window.bench = bench;
