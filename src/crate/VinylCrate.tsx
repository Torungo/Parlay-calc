import { memo, useCallback, useEffect, useId, useLayoutEffect, useMemo, useRef, useState, type CSSProperties, type KeyboardEvent, type PointerEvent, type ReactNode } from 'react';
import { flushSync } from 'react-dom';
import { animate, motionValue, type AnimationPlaybackControls } from 'motion/react';
import type { CrateItem, VinylCrateProps } from '@/props';
import { count, releasedIn } from '@/lib/format';
import { spring, useCalm } from '@/lib/motion';
import { useApp } from '@/state/app';
import { Button, Icon, PriceSticker, RarityLine } from '@/ui';
import { hash } from './hash';
import { Lamp } from './Lamp';
import { boardTransform, CRATE, pose, project, sleeveTransform, topEdge } from './pose';
import { SleeveArt } from './SleeveArt';
import './crate.css';

type RecordItem = Extract<CrateItem, { kind: 'record' }>;
const FRONT = 4, BACK = 10; // sleeves kept in the DOM around the current one: 15
const FAR_TABS = 3; // divider cards further back whose tabs still show
const REST = { restDelta: 0.002, restSpeed: 0.02 };
/** Filling the crate: records drop in from the back to the front, each a moment after the last. */
const FALL = 0.4, STAGGER = 0.034, HEIGHT = 0.72;
/** Blank sleeves falling into a crate look broken, so the first covers get this long to arrive before the crate fills. */
const PATIENCE = 700;
const GHOSTS = Array.from({ length: 9 }, (_, i) => i);

type Node = { key: string; index: number; jitter: number; root: HTMLElement; shade: HTMLElement | null; passed: boolean; card: boolean };
type Win = { base: number; fast: boolean };

/** When Tab was last pressed. Arriving that way frames the record in front; flipping with the arrows does not need a frame. */
let tabbed = -1e9;
if (typeof window !== 'undefined') window.addEventListener('keydown', (e) => { if (e.key === 'Tab') tabbed = performance.now(); }, true);

const isRecord = (it: CrateItem | undefined): it is RecordItem => it?.kind === 'record';
/** Nearest record at or after `from` in a direction. Divider cards are flipped past, never held up. */
function seek(items: CrateItem[], from: number, dir: 1 | -1): number | null {
  for (let i = from; i >= 0 && i < items.length; i += dir) if (isRecord(items[i])) return i;
  return null;
}
const settleOn = (items: CrateItem[], i: number, dir: 1 | -1 = 1): number => {
  const at = Math.min(items.length - 1, Math.max(0, i));
  return seek(items, at, dir) ?? seek(items, at, dir === 1 ? -1 : 1) ?? Math.max(0, at);
};
const permute = (items: CrateItem[], order: string[] | null) => {
  if (!order) return items;
  const by = new Map(items.map((i) => [i.key, i]));
  return order.length === items.length && order.every((k) => by.has(k)) ? order.map((k) => by.get(k)!) : items;
};

/** Everything that moves, outside React: one position drives every sleeve. */
class Rack {
  pos = motionValue(0);
  lift = motionValue(0); // 1 while a record is being moved to another place
  /** Seconds since the crate began to fill. Infinity once everything has landed. */
  drop = motionValue(Infinity);
  size = 300;
  nodes = new Map<string, Node>();
  held: string | null = null;
  shift = new Map<string, ReturnType<typeof motionValue<number>>>();
  paintOne(n: Node) {
    const off = this.shift.get(n.key);
    let d = n.index + (off ? off.get() : 0) - this.pos.get(), up = 0;
    if (n.key === this.held) { up = this.lift.get(); d *= 1 - up; }
    const p = pose(d, n.jitter), since = this.drop.get();
    if (up) { p.y += 0.13 * up; p.z += 0.08 * up; }
    if (since !== Infinity) {
      const t = Math.min(1, Math.max(0, (since - STAGGER * Math.max(0, BACK - Math.max(0, d))) / FALL)), k = 1 - (1 - t) ** 3;
      p.y += HEIGHT * (1 - k) - 0.035 * Math.sin(Math.PI * k) * (t > 0.6 ? 1 : 0); // sinks in a touch as it lands
      p.roll += n.jitter * 5 * (1 - k);
      p.opacity = Math.min(p.opacity, t * 5);
    }
    n.root.style.transform = sleeveTransform(p, this.size);
    n.root.style.opacity = p.opacity < 1 ? p.opacity.toFixed(3) : '';
    n.root.style.visibility = p.opacity <= 0 ? 'hidden' : '';
    if (n.shade) n.shade.style.opacity = (n.card && d < 0 ? Math.min(0.9, p.shade * 2.3) : p.shade).toFixed(3); // pale card stock would glare at the front
    const passed = d < -0.55; // a card that has been flipped lies face down: its tab says nothing any more
    if (passed !== n.passed) { n.passed = passed; n.root.toggleAttribute('data-passed', passed); }
  }
  paint = () => { for (const n of this.nodes.values()) this.paintOne(n); };
}

export function VinylCrate({ items: given, index, onIndex, onPull, onSave, color, onReorder, loading = false, label, caption, aside }: VinylCrateProps) {
  const calm = useCalm(), id = useId();
  const [order, setOrder] = useState<string[] | null>(null);
  const items = useMemo(() => permute(given, order), [given, order]);
  const [rack] = useState(() => new Rack());
  const [box, setBox] = useState<Fit | null>(null);
  const [win, setWin] = useState<Win>(() => ({ base: settleOn(given, index), fast: false }));
  const crate = useRef<HTMLDivElement>(null), stage = useRef<HTMLDivElement>(null), list = useRef<HTMLDivElement>(null);
  const outId = useApp((s) => (s.open?.from ? s.open.card.id : null)); // this record is in my hands, not in the crate

  // The latest props for handlers that live as long as the component.
  const live = useRef({ items, onIndex, onPull, onSave, onReorder, calm, given });
  live.current = { items, onIndex, onPull, onSave, onReorder, calm, given };
  const target = useRef(win.base);
  const run = useRef<AnimationPlaybackControls | null>(null);
  const flick = useRef(false);

  const fill = useRef<AnimationPlaybackControls | null>(null), fills = useRef(0), [filling, setFilling] = useState(false);
  /** New records fall into the crate. Flipping can start at once: this only adds height. */
  const dropIn = useCallback(() => {
    fill.current?.stop();
    const turn = ++fills.current, { items, calm } = live.current, at = target.current;
    if (calm) { rack.drop.jump(Infinity); setFilling(false); return; }
    rack.drop.jump(0); setFilling(true);
    const start = () => {
      if (turn !== fills.current) return;
      fills.current++; setFilling(false);
      const time = STAGGER * BACK + FALL;
      fill.current = animate(0, time, { duration: time, ease: 'linear', onUpdate: (v) => rack.drop.set(v), onComplete: () => rack.drop.jump(Infinity) });
    };
    const covers = items.slice(at, at + 7).flatMap((it) => (isRecord(it) ? [it.card.thumb ?? it.card.cover] : [])).filter((s) => s !== null);
    void Promise.allSettled(covers.map((src) => { const im = new Image(); im.src = src; return im.decode(); })).then(start);
    setTimeout(start, PATIENCE);
  }, [rack]);

  const report = useCallback((i: number) => { target.current = i; live.current.onIndex(i); }, []);

  const spinTo = useCallback((to: number) => {
    const { pos } = rack;
    run.current?.stop(); flick.current = false;
    if (live.current.calm) { pos.jump(to); return; }
    const far = to - pos.get();
    if (Math.abs(far) > 18) pos.jump(to - Math.sign(far) * 14); // riffle the last few instead of hundreds
    run.current = animate(pos, to, { ...spring.sleeve, ...REST });
  }, [rack]);

  const go = useCallback((i: number, dir: 1 | -1 = i >= target.current ? 1 : -1) => {
    const to = settleOn(live.current.items, i, dir);
    if (to !== target.current) report(to);
    spinTo(to);
  }, [report, spinTo]);
  const step = useCallback((dir: 1 | -1, times = 1) => {
    let to = target.current;
    while (times--) to = seek(live.current.items, to + dir, dir) ?? to;
    if (to === target.current) { // the end of the crate gives a little and comes back
      if (!live.current.calm && live.current.items.length) { run.current?.stop(); run.current = animate(rack.pos, to, { ...spring.sleeve, ...REST, velocity: dir * 2.2 }); }
      return;
    }
    go(to, dir);
  }, [go, rack]);
  const section = useCallback((dir: 1 | -1) => {
    const { items } = live.current, at = target.current;
    const starts = items.flatMap((it, i) => (it.kind === 'divider' ? [i] : []));
    if (!starts.length) { step(dir, 10); return; }
    const here = starts.filter((i) => i < at).at(-1) ?? -1;
    const to = dir === 1 ? starts.find((i) => i > at) : at - here > 1 ? here : starts.filter((i) => i < here).at(-1);
    if (to !== undefined && to >= 0) go(to, 1);
  }, [go, step]);

  // Paint on every change of position; tell React only when the sleeve in front changes.
  useEffect(() => {
    let last: Win = { base: NaN, fast: false };
    const sync = () => {
      const { items } = live.current, p = rack.pos.get(), v = Math.abs(rack.pos.getVelocity());
      const base = Math.min(items.length - 1, Math.max(0, Math.round(p))), fast = v > 11;
      if (base !== last.base || fast !== last.fast) { last = { base, fast }; setWin(last); }
    };
    const offs = [
      rack.pos.on('change', () => {
        rack.paint(); sync();
        // A flick coasts, then the last sleeve falls into place with the same spring as a single flip.
        if (flick.current && Math.abs(target.current - rack.pos.get()) < 1.1) { flick.current = false; run.current = animate(rack.pos, target.current, { ...spring.sleeve, ...REST }); }
      }),
      rack.pos.on('animationComplete', sync),
      rack.lift.on('change', rack.paint),
      rack.drop.on('change', rack.paint),
    ];
    if (rack.pos.get() !== target.current) spinTo(target.current); // pick up again after a remount
    return () => { offs.forEach((f) => f()); run.current?.stop(); fill.current?.stop(); fills.current++; };
  }, [rack, spinTo]);

  // Follow the props: a new index, more records arriving, or a different crate altogether.
  const was = useRef<{ keys: string[]; index: number } | null>(null);
  useLayoutEffect(() => {
    const prev = was.current, keys = items.map((i) => i.key);
    was.current = { keys, index };
    if (!keys.length) { target.current = 0; rack.pos.jump(0); return; }
    const enter = (at: number) => { const to = settleOn(items, at); run.current?.stop(); flick.current = false; rack.pos.jump(to); setWin({ base: to, fast: false }); target.current = to; if (to !== index) onIndex(to); dropIn(); };
    if (!prev || !prev.keys.length) { enter(index); return; }
    const moved = keys.length !== prev.keys.length || keys.some((k, i) => k !== prev.keys[i]);
    const asked = index !== prev.index && index !== target.current;
    if (moved) {
      const at = keys.indexOf(prev.keys[target.current]);
      if (at < 0 || (asked && !keys.includes(prev.keys[prev.index]))) { enter(at < 0 && !asked ? Math.min(index, target.current) : index); return; }
      if (at !== target.current) { // records were filed in front of this one: stay with it
        const d = at - target.current;
        run.current?.stop(); rack.pos.jump(rack.pos.get() + d); target.current = at;
        if (!asked) { onIndex(at); spinTo(at); return; }
      }
    }
    if (asked) { const to = settleOn(items, index, index >= target.current ? 1 : -1); target.current = to; spinTo(to); if (to !== index) onIndex(to); }
  }, [items, index]); // eslint-disable-line

  // ---------- Size ----------
  const roomy = useRef(!!aside); roomy.current = !!aside;
  useLayoutEffect(() => {
    const el = stage.current!.parentElement!; // the whole crate: the stage itself depends on the result
    const measure = () => { const f = fit(el.clientWidth, el.clientHeight, roomy.current); rack.size = f.size; setBox((b) => (b && (Object.keys(f) as (keyof Fit)[]).every((k) => b[k] === f[k]) ? b : f)); };
    measure();
    const ro = new ResizeObserver(measure); ro.observe(el);
    return () => ro.disconnect();
  }, [rack, !!aside]); // eslint-disable-line
  useLayoutEffect(rack.paint, [box, rack]);

  // ---------- Reorder ----------
  const move = useCallback((dir: 1 | -1) => {
    const { items } = live.current, from = target.current, to = from + dir;
    if (!isRecord(items[from]) || !items[to]) return false;
    const keys = items.map((i) => i.key), mine = keys[from], other = keys[to];
    keys[from] = other; keys[to] = mine;
    rack.held = mine;
    const slide = motionValue(live.current.calm ? 0 : (rack.shift.get(other)?.get() ?? 0) + dir);
    rack.shift.set(other, slide);
    was.current = { keys, index: to }; target.current = to;
    flushSync(() => setOrder(keys));
    slide.on('change', rack.paint);
    if (slide.get()) animate(slide, 0, { ...spring.sleeve, ...REST, onComplete: () => { if (rack.shift.get(other) === slide) rack.shift.delete(other); } });
    else rack.shift.delete(other);
    spinTo(to); live.current.onIndex(to);
    return true;
  }, [rack, spinTo]);
  const pickUp = useCallback(() => {
    const it = live.current.items[target.current];
    if (!it) return;
    rack.held = it.key;
    if (live.current.calm) rack.lift.jump(1); else animate(rack.lift, 1, spring.lift);
  }, [rack]);
  const putDown = useCallback(() => {
    const done = () => { rack.held = null; rack.paint(); };
    if (live.current.calm) { rack.lift.jump(0); done(); } else animate(rack.lift, 0, { ...spring.lift, onComplete: () => { if (rack.lift.get() < 0.01) done(); } });
  }, [rack]);
  const commit = useCallback(() => { live.current.onReorder?.(live.current.items.map((i) => i.key)); }, []);
  // Once the owner hands back a list, theirs is the truth again.
  const lifted = useRef(false);
  useEffect(() => { if (!lifted.current) setOrder(null); }, [given]);

  // ---------- Pointer: pull toward me (down) or swipe left to go deeper ----------
  const hand = useRef<{ x: number; y: number; from: number; axis: 'x' | 'y' | null; id: number; moving: boolean; timer: number; carry: number | null; trail: { t: number; p: number }[]; t: number } | null>(null);
  const suppressClick = useRef(false);
  const onPointerDown = (e: PointerEvent) => {
    if (e.button !== 0 || !e.isPrimary || !items.length) return;
    const moving = Math.abs(rack.pos.getVelocity()) > 1.5;
    suppressClick.current = false;
    if (moving) { run.current?.stop(); flick.current = false; } // catch it midway
    const h = { x: e.clientX, y: e.clientY, from: rack.pos.get(), axis: null, id: e.pointerId, moving, timer: 0, carry: null, trail: [], t: e.timeStamp };
    hand.current = h;
    if (onReorder && !moving && (e.target as Element).closest('[data-current]')) h.timer = window.setTimeout(() => {
      if (hand.current !== h || hand.current.axis) return;
      hand.current.carry = e.clientY; lifted.current = true; suppressClick.current = true; pickUp();
      stage.current?.setPointerCapture(h.id);
    }, 320);
  };
  const carryTo = (y: number) => {
    const h = hand.current!, pitch = Math.max(30, rack.size * 0.12);
    while (h.carry !== null && Math.abs(y - h.carry) >= pitch) { const dir = y < h.carry ? 1 : -1; h.carry -= dir * pitch; if (!move(dir)) break; }
  };
  const onPointerMove = (e: PointerEvent) => {
    const h = hand.current;
    if (!h || h.id !== e.pointerId) return;
    if (h.carry !== null) { carryTo(e.clientY); return; }
    const dx = e.clientX - h.x, dy = e.clientY - h.y;
    if (!h.axis) {
      if (Math.hypot(dx, dy) < 7) return;
      h.axis = Math.abs(dx) > Math.abs(dy) ? 'x' : 'y'; clearTimeout(h.timer);
      run.current?.stop(); flick.current = false; h.from = rack.pos.get(); h.trail.push({ t: h.t, p: h.from });
      suppressClick.current = true; stage.current?.setPointerCapture(e.pointerId);
      stage.current?.setAttribute('data-grab', '');
    }
    const by = (h.axis === 'y' ? dy : -dx) / (rack.size * 0.5);
    h.trail.push({ t: e.timeStamp, p: h.from + by }); if (h.trail.length > 12) h.trail.shift();
    rack.pos.set(give(h.from + by, items));
  };
  const onPointerUp = (e: PointerEvent) => {
    const h = hand.current;
    if (!h || h.id !== e.pointerId) return;
    hand.current = null; clearTimeout(h.timer); stage.current?.removeAttribute('data-grab');
    if (h.carry !== null) { lifted.current = false; putDown(); commit(); return; }
    if (!h.axis) { if (h.moving) { suppressClick.current = true; go(Math.round(rack.pos.get())); } return; }
    const v = e.type === 'pointercancel' ? 0 : throwSpeed(h.trail, e.timeStamp), p = rack.pos.get(), dir = v > 0 ? 1 : -1;
    if (calm || Math.abs(v) < 1.2) { go(Math.round(p), p >= h.from ? 1 : -1); return; }
    if (Math.abs(v) < 5) { go(dir === 1 ? Math.floor(p) + 1 : Math.ceil(p) - 1, dir); return; }
    const to = settleOn(items, Math.round(p + Math.max(-90, Math.min(90, v)) * 0.45), dir);
    if (to !== target.current) report(to);
    if (Math.abs(to - p) < 1.5) { spinTo(to); return; }
    flick.current = true;
    run.current = animate(rack.pos, to, { type: 'inertia', velocity: v, power: 0.45, timeConstant: 420, modifyTarget: () => to, restDelta: 0.01 });
  };
  const onClick = (e: React.MouseEvent) => {
    if (suppressClick.current) { suppressClick.current = false; return; }
    const el = (e.target as Element).closest<HTMLElement>('[data-index]');
    if (!el) return;
    const i = Number(el.dataset.index), it = items[i];
    if (it?.kind === 'divider') go(i, 1);
    else if (i === target.current) pull();
    else go(i);
  };

  // The crate turns a little toward the mouse. It eases on its own clock and stops asking for frames once it is there.
  useEffect(() => {
    const el = stage.current!.parentElement!;
    if (calm || !matchMedia('(hover: hover) and (pointer: fine)').matches) return;
    let raf = 0, last = 0, x = 0, y = 0, tx = 0, ty = 0;
    const tick = (now: number) => {
      const k = 1 - Math.exp(-Math.min(50, now - last) / 170); last = now;
      x += (tx - x) * k; y += (ty - y) * k;
      const done = Math.abs(tx - x) + Math.abs(ty - y) < 0.01;
      if (done) { x = tx; y = ty; }
      el.style.setProperty('--cy', `${x.toFixed(3)}deg`); el.style.setProperty('--cx', `${y.toFixed(3)}deg`);
      raf = done ? 0 : requestAnimationFrame(tick);
    };
    const aim = (a: number, b: number) => { tx = a; ty = b; if (!raf) { last = performance.now(); raf = requestAnimationFrame(tick); } };
    const move = (e: globalThis.PointerEvent) => { if (e.pointerType !== 'mouse') return; const r = el.getBoundingClientRect(); aim(((e.clientX - r.left) / r.width - 0.5) * 7, ((e.clientY - r.top) / r.height - 0.5) * -3.4); };
    const leave = () => aim(0, 0);
    el.addEventListener('pointermove', move, { passive: true }); el.addEventListener('pointerleave', leave);
    return () => { cancelAnimationFrame(raf); el.removeEventListener('pointermove', move); el.removeEventListener('pointerleave', leave); el.style.removeProperty('--cx'); el.style.removeProperty('--cy'); };
  }, [calm]);

  // Wheel: one notch is one sleeve. A trackpad scrubs, then the nearest sleeve settles.
  useEffect(() => {
    const el = stage.current!;
    let mode: 'notch' | 'scrub' | null = null, idle = 0, from = 0;
    const onWheel = (e: WheelEvent) => {
      if (e.ctrlKey || !live.current.items.length || hand.current?.axis) return;
      e.preventDefault();
      const raw = Math.abs(e.deltaY) >= Math.abs(e.deltaX) ? e.deltaY : e.deltaX;
      if (!raw) return;
      const px = e.deltaMode === 1 ? raw * 40 : e.deltaMode === 2 ? raw * 400 : raw;
      if (!mode) { mode = e.deltaMode !== 0 || Math.abs(px) >= 80 ? 'notch' : 'scrub'; from = rack.pos.get(); }
      clearTimeout(idle);
      if (mode === 'notch' || live.current.calm) {
        idle = window.setTimeout(() => { mode = null; }, 160);
        if (live.current.calm && mode === 'scrub') { from += px / 110; if (Math.abs(from - target.current) >= 1) step(px > 0 ? 1 : -1); return; }
        step(px > 0 ? 1 : -1, Math.min(6, Math.max(1, Math.round(Math.abs(px) / 120))));
        return;
      }
      run.current?.stop(); flick.current = false;
      rack.pos.set(give(rack.pos.get() + px / 85, live.current.items));
      idle = window.setTimeout(() => {
        mode = null;
        const p = rack.pos.get(), dir = p >= from ? 1 : -1; // a short nudge is enough to flip one
        go(dir === 1 ? Math.floor(p + 0.7) : Math.ceil(p - 0.7), dir);
      }, 110);
    };
    el.addEventListener('wheel', onWheel, { passive: false });
    return () => { el.removeEventListener('wheel', onWheel); clearTimeout(idle); };
  }, [rack, go, step]);

  // ---------- Current record ----------
  const rectOf = (key: string) => rack.nodes.get(key)?.root.getBoundingClientRect() ?? stage.current!.getBoundingClientRect();
  const front = win.base >= 0 ? items[settleOn(items, win.base)] : undefined;
  const current = isRecord(front) ? front : undefined;
  const pull = () => { const it = items[target.current]; if (isRecord(it)) onPull(it.card, it.key, rectOf(it.key)); };
  const save = () => { const it = items[target.current]; if (isRecord(it)) onSave?.(it.card, it.key, rectOf(it.key)); };

  const onKeyDown = (e: KeyboardEvent) => {
    if (e.ctrlKey || e.metaKey || !items.length) return;
    const k = e.key;
    if (e.altKey) {
      if (!onReorder || (k !== 'ArrowLeft' && k !== 'ArrowRight')) return;
      e.preventDefault(); e.stopPropagation();
      if (rack.lift.get() === 0) rack.lift.jump(calm ? 0 : 0.6);
      if (move(k === 'ArrowRight' ? 1 : -1)) commit();
      putDown(); return;
    }
    const act = k === 'ArrowRight' ? () => step(1) : k === 'ArrowLeft' ? () => step(-1) : k === 'Enter' || k === 'ArrowUp' ? pull
      : k === 'PageDown' ? () => section(1) : k === 'PageUp' ? () => section(-1) : k === 'Home' ? () => go(0, 1) : k === 'End' ? () => go(items.length - 1, -1)
        : (k === 's' || k === 'S') && onSave && !e.repeat ? save : null;
    if (!act || e.target !== list.current) return;
    e.preventDefault(); e.stopPropagation(); act();
  };

  // ---------- What to render ----------
  const register = useCallback((n: Node | null, key: string) => { if (n) { rack.nodes.set(key, n); rack.paintOne(n); } else rack.nodes.delete(key); }, [rack]);
  const tabs = useMemo(() => tabLayout(items, box?.size ?? 300), [items, box?.size]);
  const numbers = useMemo(() => { let n = 0; return items.map((i) => (isRecord(i) ? ++n : n)); }, [items]);
  const total = numbers.at(-1) ?? 0;
  const shown = useMemo(() => {
    if (loading) return [];
    const lo = Math.max(0, win.base - FRONT), hi = Math.min(items.length - 1, win.base + BACK), out: number[] = [];
    for (let i = lo; i <= hi; i++) out.push(i);
    let far = 0;
    for (const i of tabs.starts) if (i > hi && far++ < FAR_TABS) out.push(i);
    return out;
  }, [items, win.base, loading, tabs]);
  const sections = useMemo(() => {
    const at = tabs.starts.filter((i) => i < win.base).at(-1);
    const it = at === undefined ? undefined : items[at];
    return it?.kind === 'divider' ? it : null;
  }, [tabs, win.base, items]);

  // Covers just past the rendered ones, asked for only once the crate has come to rest.
  useEffect(() => {
    if (win.fast || loading) return;
    const t = setTimeout(() => {
      for (let i = win.base + 1; i <= win.base + BACK + 6; i++) {
        const it = items[i];
        if (!isRecord(it)) continue;
        const near = i <= win.base + 5, src = near ? it.card.cover ?? it.card.thumb : it.card.thumb;
        if (src) { const im = new Image(); im.decoding = 'async'; im.src = src; }
      }
    }, 180);
    return () => clearTimeout(t);
  }, [win, items, loading]);

  // Spoken once the crate has settled, and only when the focused list does not already say it.
  const [said, say] = useState('');
  const currentText = current ? spoken(current, numbers[items.indexOf(current)], total) : '';
  useEffect(() => { const t = setTimeout(() => { if (document.activeElement !== list.current) say(loading ? 'Loading records' : currentText); }, 450); return () => clearTimeout(t); }, [currentText, loading]);

  const s = box?.size ?? 0, plain = (e: { currentTarget: HTMLElement }) => { delete e.currentTarget.dataset.keys; };
  const vars = { '--edge': color ?? undefined, '--size': `${s}px`, '--ox': `${box?.x ?? 0}px`, '--oy': `${box?.y ?? 0}px`, '--side': `${box?.side ?? 0}px`, '--side-top': `${box?.sideTop ?? 0}px`, '--side-w': `${box?.sideWidth ?? 0}px`, '--below': `${box?.below ?? 0}px` } as CSSProperties;
  return (
    <div ref={crate} className="crate" data-wide={box?.wide} data-tinted={!!color} style={vars} aria-busy={loading} onKeyDownCapture={plain} onPointerDownCapture={plain}>
      <div className="crate-light"><Lamp src={current && !loading ? current.card.thumb ?? current.card.cover : null} resting={!win.fast} /></div>
      <div ref={stage} className="crate-stage" onPointerDown={onPointerDown} onPointerMove={onPointerMove} onPointerUp={onPointerUp} onPointerCancel={onPointerUp} onClick={onClick}>
        {box && <Shell size={s} part="inside" />}
        <div ref={list} className="crate-list" role="listbox" tabIndex={0} aria-label={label} aria-activedescendant={current && !loading ? `${id}-${current.key}` : undefined} onKeyDown={onKeyDown}
          onFocus={() => { if (performance.now() - tabbed < 120) crate.current!.dataset.keys = ''; }} onBlur={() => { delete crate.current!.dataset.keys; }}
          aria-keyshortcuts={`ArrowLeft ArrowRight Enter PageUp PageDown${onReorder ? ' Alt+ArrowLeft Alt+ArrowRight' : ''}`}>
          {box && shown.map((i) => {
            const it = items[i], near = Math.abs(i - win.base) <= 3;
            return it.kind === 'record'
              ? <Sleeve key={it.key} item={it} index={i} z={items.length - i} register={register} full={near && !win.fast} current={i === win.base} out={it.card.id === outId}
                  id={`${id}-${it.key}`} number={numbers[i]} total={total} />
              : <DividerCard key={it.key} item={it} index={i} z={items.length - i} register={register} left={tabs.tab.get(i)?.left ?? 0} width={tabs.tab.get(i)?.width ?? 0.3} />;
          })}
          {box && (loading || filling) && GHOSTS.map((i) => <Ghost key={i} at={i} size={s} />)}
        </div>
        {box && <Shell size={s} part="front" />}
        {box && sections && !loading && <FrontLabel size={s} item={sections} onBack={() => section(-1)} />}
      </div>
      <div className="crate-side">
        {loading ? <CaptionGhost /> : current && <>
          <div className="crate-caption" key={current.key}>{caption ? caption(current) : <DefaultCaption item={current} />}</div>
          <div className="crate-actions">
            {onSave && <Button icon="save" onClick={save}>Save</Button>}
            <Button kind="quiet" icon="up" onClick={pull}>Pull it out</Button>
            {onReorder && items.length > 1 && <MoveHandle onStart={() => { lifted.current = true; pickUp(); }} onMove={move} onEnd={() => { lifted.current = false; putDown(); commit(); }} onKey={onKeyDown} />}
            <span className="crate-count">{count(numbers[items.indexOf(current)])} of {count(total)}</span>
          </div>
        </>}
        {!loading && !current && aside}
      </div>
      <div className="sr" role="status" aria-live="polite">{said}</div>
    </div>
  );
}

const spoken = (it: RecordItem, n: number, total: number) => `${it.card.title} by ${it.card.artist}${it.sub ? `, ${it.sub}` : ''}${it.card.year ? `, ${it.card.year}` : ''}${it.card.country && it.card.country !== 'Unknown' ? `, released in ${it.card.country}` : ''}. ${n} of ${total}`;

/** Sleeves per second over the last moments of a drag. Zero when the hand had already stopped. */
function throwSpeed(trail: { t: number; p: number }[], now: number): number {
  const recent = trail.filter((s) => now - s.t < 130), a = recent[0] ?? trail.at(-1), b = trail.at(-1);
  if (!a || !b || now - b.t > 110) return 0;
  if (a === b) return 0;
  return ((b.p - a.p) / Math.max(12, b.t - a.t)) * 1000;
}

/** Rubber at both ends: the crate gives, but never opens onto nothing. */
function give(p: number, items: CrateItem[]): number {
  const lo = settleOn(items, 0, 1), hi = settleOn(items, items.length - 1, -1);
  if (p < lo) return lo - 0.42 * (1 - Math.exp((p - lo) / 1.2));
  if (p > hi) return hi + 0.42 * (1 - Math.exp((hi - p) / 1.2));
  return p;
}

// ---------- Fitting the stage ----------
type Fit = { size: number; x: number; y: number; wide: boolean; side: number; sideTop: number; sideWidth: number; below: number };
const TOP = topEdge(pose(40)) - 0.13; // highest thing: the tab of the last divider
const HELD = topEdge(pose(0));
const BOARD = project(0, CRATE.height, CRATE.front).y;
const HALF = project(CRATE.width / 2, CRATE.height, CRATE.front).x;
/** `roomy`: there are words instead of a caption, so a phone gives them more height. */
function fit(w: number, h: number, roomy: boolean): Fit {
  const wide = w >= 720 && w > h * 1.05;
  const below = wide ? 0 : roomy ? Math.min(330, h * 0.56) : Math.min(172, h * 0.33);
  const face = wide ? 0.2 : 0.23; // how much of the front board shows
  const room = h - below, gap = wide ? Math.min(84, w * 0.05) : 0, sideWidth = wide ? Math.min(440, Math.max(240, w * 0.31)) : w;
  const size = Math.max(90, Math.min(640, (room - 10) / (BOARD + face - TOP), wide ? (w - sideWidth - gap * 2.4) / (HALF * 2) : (w - 12) / (HALF * 2)));
  const x = wide ? (w - (HALF * 2 * size + gap + sideWidth)) / 2 + HALF * size : w / 2;
  const y = room - (BOARD + face) * size;
  return { size: Math.round(size), x: Math.round(x), y: Math.round(y), wide, side: Math.round(x + HALF * size + gap), sideTop: Math.round(Math.max(24, y + HELD * size)), sideWidth: Math.round(sideWidth), below: Math.round(below) };
}

/** Tabs step left to right across the cards, like a filing drawer, so neighbours never cover each other. */
function tabLayout(items: CrateItem[], size: number) {
  const starts: number[] = [], widths: number[] = [], font = Math.min(21, Math.max(13, size * 0.054));
  items.forEach((it, i) => { if (it.kind === 'divider') { starts.push(i); widths.push(Math.min(0.62, (it.label.length * font * 0.78 + 26) / size)); } });
  const tab = new Map<number, { left: number; width: number }>();
  let next = 0.02;
  starts.forEach((i, n) => { if (next + widths[n] > 0.98) next = 0.02; tab.set(i, { left: next, width: widths[n] }); next += widths[n] + 0.015; });
  return { starts, tab };
}

// ---------- Pieces ----------
type Placed = { index: number; z: number; register: (n: Node | null, key: string) => void };
function usePlaced(key: string, { index, register }: Placed) {
  const root = useRef<HTMLDivElement>(null), shade = useRef<HTMLSpanElement>(null), node = useRef<Node | null>(null);
  useLayoutEffect(() => {
    node.current = { key, index, jitter: ((hash(key) % 1000) / 500) - 1, root: root.current!, shade: shade.current, passed: root.current!.hasAttribute('data-passed'), card: key.startsWith('d:') || key.startsWith('label:') };
    register(node.current, key);
  }, [key, index, register]);
  useLayoutEffect(() => () => register(null, key), [key, register]);
  return { root, shade };
}

const Sleeve = memo(function Sleeve({ item, full, current, out, id, number, total, ...at }: Placed & { item: RecordItem; full: boolean; current: boolean; out: boolean; id: string; number: number; total: number }) {
  const { root, shade } = usePlaced(item.key, at);
  return <div ref={root} id={id} className="crate-sleeve" role="option" aria-selected={current} aria-setsize={total} aria-posinset={number} aria-label={spoken(item, number, total)}
    data-index={at.index} data-current={current || undefined} data-release={item.card.id} style={{ zIndex: at.z }}>
    <div className="crate-peek" data-out={out}>
      <SleeveArt card={item.card} size={full ? 'full' : 'thumb'} priority={current} />
      <span className="crate-paper" />
      <PriceSticker rarity={item.card.rarity} className="crate-price" />
      <span ref={shade} className="crate-shade" />
    </div>
  </div>;
});

const DividerCard = memo(function DividerCard({ item, left, width, ...at }: Placed & { item: Extract<CrateItem, { kind: 'divider' }>; left: number; width: number }) {
  const { root, shade } = usePlaced(item.key, at);
  return <div ref={root} className="crate-sleeve crate-divider" role="presentation" data-index={at.index} style={{ zIndex: at.z, '--card': item.color } as CSSProperties}>
    <div className="crate-peek">
      <span className="crate-tab" style={{ left: `${left * 100}%`, width: `${width * 100}%` }}><span dir="auto">{item.label}</span></span>
      <span className="crate-card" />
      <span ref={shade} className="crate-shade" />
    </div>
  </div>;
});

const Ghost = ({ at, size }: { at: number; size: number }) => {
  const p = pose(at, ((hash(`g${at}`) % 1000) / 500) - 1);
  return <div className="crate-sleeve crate-ghost" style={{ zIndex: 20 - at, transform: sleeveTransform(p, size) }}><div className="crate-peek"><span className="crate-paper" /><span className="crate-shade" style={{ opacity: p.shade * 0.8 }} /><span className="crate-breath" style={{ animationDelay: `${at * 110}ms` }} /></div></div>;
};

/** The crate: dark boards, a lit rim, nothing else. */
const Shell = memo(function Shell({ size: s, part }: { size: number; part: 'inside' | 'front' }) {
  const { width: w, height: h, front, back } = CRATE, deep = front - back, rim = 0.034, l = -w / 2;
  const board = (name: string, bw: number, bh: number, x: number, y: number, z: number, turn = '') =>
    <span key={name + x} className={`crate-board crate-${name}`} style={{ width: bw * s, height: bh * s, transform: boardTransform(s, x, y, z, turn) }} />;
  if (part === 'front') return <div className="crate-shell" aria-hidden>
    {board('face', w + rim * 2, h, l - rim, h, front + rim)}
    {board('rim-front', w + rim * 2, rim, l - rim, h, front, 'rotateX(90deg)')}
  </div>;
  return <div className="crate-shell" aria-hidden>
    {board('floor', w, deep, l, 0, back, 'rotateX(90deg)')}
    {board('back', w, h, l, h, back)}
    {board('left', deep, h, l, h, back, 'rotateY(-90deg)')}
    {board('right', deep, h, l + w, h, back, 'rotateY(-90deg)')}
    {board('rim-back', w + rim * 2, rim, l - rim, h, back - rim, 'rotateX(90deg)')}
    {board('rim-side', rim, deep, l - rim, h, back, 'rotateX(90deg)')}
    {board('rim-side', rim, deep, l + w, h, back, 'rotateX(90deg)')}
  </div>;
});

/** The card on the front board names the section I am in, since its own divider has already been flipped. */
function FrontLabel({ size: s, item, onBack }: { size: number; item: Extract<CrateItem, { kind: 'divider' }>; onBack: () => void }) {
  return <button type="button" tabIndex={-1} className="crate-front-label" aria-label={`Section: ${item.label}. Go back a section`} title="Go back a section" onPointerDown={(e) => e.stopPropagation()} onClick={(e) => { e.stopPropagation(); onBack(); }}
    style={{ transform: `${boardTransform(s, 0, CRATE.height - 0.045, CRATE.front + 0.036)} translateX(-50%)`, '--card': item.color } as CSSProperties}><span dir="auto">{item.label}</span></button>;
}

function MoveHandle({ onStart, onMove, onEnd, onKey }: { onStart: () => void; onMove: (d: 1 | -1) => boolean; onEnd: () => void; onKey: (e: KeyboardEvent) => void }) {
  const at = useRef<number | null>(null);
  const end = () => { if (at.current === null) return; at.current = null; onEnd(); };
  return <button type="button" className="btn quiet crate-move" title="Drag up to move it back, down to bring it forward" aria-label="Move this record. Drag up or down, or press Alt with Left or Right" onKeyDown={onKey}
    onPointerDown={(e) => { e.currentTarget.setPointerCapture(e.pointerId); at.current = e.clientY; onStart(); }}
    onPointerMove={(e) => { while (at.current !== null && Math.abs(e.clientY - at.current) >= 30) { const dir = e.clientY < at.current ? 1 : -1; at.current -= dir * 30; if (!onMove(dir)) break; } }}
    onPointerUp={end} onPointerCancel={end}><Icon name="drag" />Move</button>;
}

function DefaultCaption({ item }: { item: RecordItem }): ReactNode {
  const c = item.card, facts = [c.formats.join(', '), [c.label, c.catno].filter(Boolean).join(' ')].filter(Boolean);
  return <>
    <div className="crate-names">
      <h3 dir="auto" title={c.title}>{c.title}</h3>
      {item.sub && <p className="crate-sub" dir="auto">{item.sub}</p>}
      <p className="crate-artist" dir="auto" title={c.artist}>{c.artist}</p>
      <p className="crate-origin">{c.year ?? 'Year unknown'}<span>{releasedIn(c.country)}</span></p>
      {facts.map((f) => <p key={f} className="crate-fact" dir="auto" title={f}>{f}</p>)}
    </div>
    <RarityLine rarity={c.rarity} />
  </>;
}
const CaptionGhost = () => <div className="crate-caption crate-caption-ghost" aria-hidden><i style={{ width: '88%' }} /><i style={{ width: '54%' }} /><i style={{ width: '66%' }} /></div>;
