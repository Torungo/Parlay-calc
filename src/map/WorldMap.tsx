import { memo, useEffect, useMemo, useRef, useState, type KeyboardEvent, type PointerEvent as ReactPointerEvent } from 'react';
import type { CountryId, Counts } from '@shared/types';
import { byId, COUNTRIES } from '@shared/countries';
import { count } from '@/lib/format';
import { useCalm } from '@/lib/motion';
import type { WorldMapProps } from '@/props';
import { Button, IconButton } from '@/ui';
import { MapEngine } from './engine';
import { inside, type World } from './geometry';
import { css, heatColor, legendSteps, readPalette, topOf, type Palette } from './heat';
import { rememberCountry } from './recent';
import { toWorld } from './view';
import { recordsText } from './words';
import { openAtlas, territoryAt } from './world';
import './map.css';

type Tip = { id: CountryId; land: string | null; from: 'mouse' | 'keys' };
const DATE = new Intl.DateTimeFormat('en-GB', { day: 'numeric', month: 'short', year: 'numeric', timeZone: 'UTC' });

export function WorldMap({ selected, counts, onSelect, covered }: WorldMapProps) {
  const root = useRef<HTMLElement>(null), surface = useRef<HTMLDivElement>(null), a = useRef<HTMLCanvasElement>(null), b = useRef<HTMLCanvasElement>(null), under = useRef<HTMLCanvasElement>(null), top = useRef<HTMLCanvasElement>(null), tipBox = useRef<HTMLDivElement>(null);
  const engine = useRef<MapEngine | null>(null), world = useRef<World | null>(null), pointer = useRef<[number, number]>([0, 0]), over = useRef(false);
  const [palette, setPalette] = useState<Palette | null>(null), [failed, setFailed] = useState(false), [attempt, setAttempt] = useState(0), [tip, setTip] = useState<Tip | null>(null);
  const calm = useCalm(), tipNow = useRef<Tip | null>(null);
  tipNow.current = tip;
  const latest = useRef({ selected, counts, covered, calm, onSelect });
  latest.current = { selected, counts, covered, calm, onSelect };

  /** What the mouse is over. Also asked again while the map moves under a resting mouse. */
  const look = () => {
    const e = engine.current, w = world.current;
    if (!e || !w || !over.current || latest.current.covered) return;
    const [px, py] = pointer.current, id = e.pick(px, py, 'mouse'), [x, y] = toWorld(e.view, e.size, px, py);
    const land = id ? w.byId.get(id)!.shapes.find((s) => x >= s.box[0] && x <= s.box[2] && y >= s.box[1] && y <= s.box[3] && inside(s.rings, x, y)) ?? null : null;
    surface.current!.style.cursor = id ? 'pointer' : '';
    hover(id, 'mouse', territoryAt(w, land, x, y));
  };
  const placeTip = () => {
    const el = tipBox.current, e = engine.current, t = tipNow.current;
    if (!el || !e || !t) return;
    const [x, y] = t.from === 'mouse' ? pointer.current : e.anchor(t.id), { w, h } = e.size, bw = el.offsetWidth, bh = el.offsetHeight;
    const left = x + 18 + bw > w - 8 ? x - 18 - bw : x + 18, up = y + 18 + bh > h - 8 ? y - 14 - bh : y + 16;
    el.style.transform = `translate3d(${Math.round(Math.max(8, left))}px, ${Math.round(Math.max(8, up))}px, 0)`;
  };

  // Set up once. Everything that changes later is handed to the engine below.
  useEffect(() => {
    let gone = false, watch: ResizeObserver | null = null, e: MapEngine | null = null;
    setFailed(false);
    const p = readPalette(document.documentElement);
    openAtlas(p).then((atlas) => {
      const el = surface.current, now = latest.current, w = atlas.world;
      if (gone || !el) return;
      e = new MapEngine(atlas, [a.current!, b.current!, under.current!], top.current!, p);
      e.onReady = () => setPalette(p);
      e.calm = now.calm; e.selected = now.selected; e.covered = now.covered; e.onMove = () => { look(); placeTip(); };
      world.current = w; engine.current = e;
      const size = () => e!.resize(el.clientWidth, el.clientHeight, parseFloat(getComputedStyle(document.documentElement).getPropertyValue('--top-h')) || 64);
      watch = new ResizeObserver(size); watch.observe(el); size();
      e.setCounts(now.counts?.counts ?? null);
    }).catch(() => { if (!gone) setFailed(true); });
    return () => { gone = true; watch?.disconnect(); e?.destroy(); engine.current = null; };
  }, [attempt]);

  useEffect(() => { if (engine.current) { engine.current.calm = calm; } }, [calm]);
  useEffect(() => { engine.current?.setCounts(counts?.counts ?? null); }, [counts]);
  useEffect(() => { engine.current?.show(selected, covered); if (covered) { setTip(null); engine.current?.setHover(null); } }, [selected, covered]);
  useEffect(() => { if (selected) rememberCountry(selected); }, [selected]);
  useEffect(placeTip, [tip]);

  const hover = (id: CountryId | null, from: Tip['from'], land: string | null = null) => {
    engine.current?.setHover(id, from === 'keys');
    setTip((t) => (id ? (t?.id === id && t.land === land && t.from === from ? t : { id, land, from }) : null));
  };

  // ---------- Pointer: drag, pinch, click ----------
  const fingers = useRef(new Map<number, [number, number]>()), gesture = useRef({ moved: 0, vx: 0, vy: 0, at: 0, two: false });
  const local = (ev: { clientX: number; clientY: number }): [number, number] => { const r = surface.current!.getBoundingClientRect(); return [ev.clientX - r.left, ev.clientY - r.top]; };
  const down = (ev: ReactPointerEvent) => {
    if (ev.button !== 0) return;
    over.current = false;
    ev.currentTarget.setPointerCapture(ev.pointerId);
    engine.current?.hold();
    fingers.current.set(ev.pointerId, local(ev));
    if (fingers.current.size === 1) gesture.current = { moved: 0, vx: 0, vy: 0, at: ev.timeStamp, two: false }; else gesture.current.two = true;
  };
  const move = (ev: ReactPointerEvent) => {
    const e = engine.current, p = local(ev), was = fingers.current.get(ev.pointerId), g = gesture.current;
    pointer.current = p;
    if (!e || !world.current) return;
    if (!was) {
      if (ev.pointerType === 'touch') return;
      over.current = true; look(); placeTip();
      return;
    }
    const dx = p[0] - was[0], dy = p[1] - was[1], slack = ev.pointerType === 'touch' ? 9 : 4;
    if (fingers.current.size === 2) {
      const other = [...fingers.current].find(([id]) => id !== ev.pointerId)![1];
      const before = Math.hypot(was[0] - other[0], was[1] - other[1]), after = Math.hypot(p[0] - other[0], p[1] - other[1]);
      fingers.current.set(ev.pointerId, p);
      e.drag(dx / 2, dy / 2); if (before > 4) e.pinch(after / before, (p[0] + other[0]) / 2, (p[1] + other[1]) / 2);
      return;
    }
    g.moved += Math.hypot(dx, dy);
    if (g.moved < slack) return;
    fingers.current.set(ev.pointerId, p);
    const dt = Math.max(1, ev.timeStamp - g.at); g.at = ev.timeStamp;
    g.vx = g.vx * 0.6 + (dx / dt) * 0.4; g.vy = g.vy * 0.6 + (dy / dt) * 0.4;
    surface.current!.style.cursor = 'grabbing';
    if (tip) hover(null, 'mouse');
    e.drag(dx, dy);
  };
  const up = (ev: ReactPointerEvent) => {
    const e = engine.current, g = gesture.current;
    if (!fingers.current.delete(ev.pointerId) || !e || fingers.current.size) return;
    surface.current!.style.cursor = '';
    const slack = ev.pointerType === 'touch' ? 9 : 4;
    if (ev.type === 'pointercancel' || g.two) return;
    if (g.moved >= slack) { if (ev.timeStamp - g.at < 60) e.glide(g.vx, g.vy); return; }
    const id = e.pick(...local(ev), ev.pointerType === 'mouse' ? 'mouse' : 'touch');
    if (id) onSelect(id);
  };
  useEffect(() => {
    const el = surface.current!;
    const wheel = (ev: WheelEvent) => {
      ev.preventDefault();
      if (latest.current.covered) return;
      const px = ev.deltaY * (ev.deltaMode === 1 ? 33 : ev.deltaMode === 2 ? 400 : 1);
      engine.current?.wheelBy(Math.exp(-Math.max(-240, Math.min(240, px)) * (ev.ctrlKey ? 0.01 : 0.0024)), ...local(ev));
    };
    el.addEventListener('wheel', wheel, { passive: false });
    return () => el.removeEventListener('wheel', wheel);
  }, []);

  return (
    <section ref={root} className="map-root" aria-label="World map" data-covered={covered || undefined} data-ready={palette ? '' : undefined}>
      <div ref={surface} className="map-surface" onPointerDown={down} onPointerMove={move} onPointerUp={up} onPointerCancel={up} onPointerLeave={() => { over.current = false; if (!fingers.current.size) hover(null, 'mouse'); }}>
        <canvas ref={under} className="map-land map-under" aria-hidden /><canvas ref={a} className="map-land" aria-hidden /><canvas ref={b} className="map-land" aria-hidden style={{ visibility: 'hidden' }} />
        <div className="map-sheen" /><div className="map-dim" /><canvas ref={top} className="map-marks" aria-hidden />
      </div>
      {tip && !covered && <div ref={tipBox} className="map-tip" aria-hidden><b>{byId[tip.id].name}</b>{tip.land && tip.land !== byId[tip.id].name && <span>Counted with {tip.land}</span>}<span>{recordsText(counts, tip.id)}</span></div>}
      <CountryButtons selected={selected} counts={counts} covered={covered} onSelect={(id) => latest.current.onSelect(id)} onFocus={(id) => { over.current = false; hover(id, 'keys'); if (id) engine.current?.reveal(id); }} engine={engine} world={world} />
      {failed && <div className="map-failed" role="alert"><p>The map could not be loaded. Country search still works.</p><Button onClick={() => setAttempt((n) => n + 1)}>Try again</Button></div>}
      {palette && <div className="map-corner" inert={covered}>
        <Legend counts={counts} palette={palette} />
        <div className="map-zoom">
          <IconButton name="plus" label="Zoom in" onClick={() => engine.current?.zoomBy(1.9)} />
          <IconButton name="minus" label="Zoom out" onClick={() => engine.current?.zoomBy(1 / 1.9)} />
          <IconButton name="globe" label="Show the whole world" onClick={() => engine.current?.goHome()} />
        </div>
      </div>}
    </section>
  );
}

/** The same scale the map uses, laid out flat: tenfold more records is always the same distance to the right. */
function Legend({ counts, palette }: { counts: Counts | null; palette: Palette }) {
  const values = useMemo(() => Object.values(counts?.counts ?? {}), [counts]), max = topOf(values), waiting = counts ? COUNTRIES.length - values.filter((n) => n != null).length : COUNTRIES.length;
  const bar = useMemo(() => Array.from({ length: 13 }, (_, i) => css(heatColor(palette, Math.expm1((i / 12) * Math.log1p(max)), max))).join(), [palette, max]);
  return (
    <div className="map-legend">
      <p>Records released in each country</p>
      <div className="map-ramp" style={{ background: `linear-gradient(90deg, ${bar})` }} />
      <ul aria-label="Map colors">{legendSteps(max).map((n) => <li key={n} data-end={n * 12 > max || undefined} style={{ left: `${(Math.log1p(n) / Math.log1p(max)) * 100}%` }}>{n === 0 ? 'None' : count(n)}</li>)}</ul>
      {waiting > 0 && <p className="map-legend-note"><i />{counts ? `Not counted yet, ${COUNTRIES.length - waiting} of ${COUNTRIES.length} done` : 'Not counted yet'}</p>}
      {counts?.baselineDate && !waiting && <p className="map-legend-note">Discogs totals, {DATE.format(new Date(counts.baselineDate))}</p>}
    </div>
  );
}

const TURN: Record<string, [number, number]> = { ArrowLeft: [-1, 0], ArrowRight: [1, 0], ArrowUp: [0, -1], ArrowDown: [0, 1] };
/** The country you reach by going that way: near, and not too far off to the side. */
export function nextCountry(world: World, from: CountryId, [dx, dy]: [number, number]): CountryId | null {
  const [x, y] = world.byId.get(from)!.at;
  let best: CountryId | null = null, bestCost = Infinity;
  for (const p of world.places) {
    const ax = p.at[0] - x, ay = p.at[1] - y, along = ax * dx + ay * dy, side = Math.abs(ax * dy) + Math.abs(ay * dx);
    if (p.id === from || along <= 0.05 || side > along * 2) continue;
    const cost = along + side * 1.6;
    if (cost < bestCost) { best = p.id; bestCost = cost; }
  }
  return best;
}

type ListProps = { selected: CountryId | null; counts: Counts | null; covered: boolean; onSelect: (id: CountryId) => void; onFocus: (id: CountryId | null) => void; engine: React.RefObject<MapEngine | null>; world: React.RefObject<World | null> };
/** All 197 as real buttons for the keyboard and screen readers. One tab stop; arrows walk across the map, Page Up and Page Down go by name. */
const CountryButtons = memo(function CountryButtons({ selected, counts, covered, onSelect, onFocus, engine, world }: ListProps) {
  const list = useRef<HTMLUListElement>(null), [stop, setStop] = useState<CountryId>(selected ?? COUNTRIES[0].id);
  useEffect(() => { if (selected) setStop(selected); }, [selected]);
  const go = (id: CountryId | null | undefined) => { if (id) { setStop(id); list.current?.querySelector<HTMLButtonElement>(`[data-id="${id}"]`)?.focus({ preventScroll: true }); } };
  const key = (ev: KeyboardEvent<HTMLUListElement>) => {
    const id = (ev.target as HTMLElement).dataset.id, e = engine.current, w = world.current;
    if (!id || ev.ctrlKey || ev.metaKey || ev.altKey) return;
    const turn = TURN[ev.key], at = COUNTRIES.findIndex((c) => c.id === id);
    if (turn && ev.shiftKey) e?.drag(-turn[0] * 90, -turn[1] * 90);
    else if (turn) { if (w) go(nextCountry(w, id, turn)); }
    else if (ev.key === 'PageDown') go(COUNTRIES[(at + 1) % COUNTRIES.length].id);
    else if (ev.key === 'PageUp') go(COUNTRIES[(at - 1 + COUNTRIES.length) % COUNTRIES.length].id);
    else if (ev.key === '+' || ev.key === '=') e?.zoomBy(1.6);
    else if (ev.key === '-') e?.zoomBy(1 / 1.6);
    else if (ev.key === '0') e?.goHome();
    else if (ev.key === 'Enter' || ev.key === ' ') { ev.stopPropagation(); return; } // the button handles it
    else return;
    ev.preventDefault(); ev.stopPropagation();
  };
  return (
    <ul ref={list} className="sr" aria-label="Countries. Arrow keys move across the map, Enter opens." inert={covered} onKeyDown={key} onBlur={() => onFocus(null)}>
      {COUNTRIES.map((c) => <li key={c.id}><button type="button" data-id={c.id} tabIndex={c.id === stop ? 0 : -1} aria-current={c.id === selected || undefined}
        onFocus={() => { setStop(c.id); onFocus(c.id); }} onClick={() => onSelect(c.id)}>{c.name}, {recordsText(counts, c.id)}</button></li>)}
    </ul>
  );
});
