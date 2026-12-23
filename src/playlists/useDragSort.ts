import { useLayoutEffect, useRef, type PointerEvent as Press } from 'react';
import { animate, type AnimationPlaybackControls } from 'motion/react';
import { isCalm, spring } from '@/lib/motion';
import { moveItem } from './logic';

type Box = { x: number; y: number; w: number; h: number };
type Held = { id: string; ids: string[]; boxes: Box[]; from: number; to: number; dx: number; dy: number; scroll: number; scroller: HTMLElement | null };
type Opts = { ids: string[]; onSort: (ids: string[]) => void; /** rows only move up and down */ axis?: 'y'; disabled?: boolean };

const scrollerOf = (el: HTMLElement): HTMLElement | null => { for (let p = el.parentElement; p; p = p.parentElement) if (/auto|scroll/.test(getComputedStyle(p).overflowY)) return p; return null; };

/**
 * Drag to reorder for rows and for wrapping shelves. Nothing renders while dragging: the others slide out of the way with
 * transforms, and React hears the new order once, on release. Esc puts everything back.
 */
export function useDragSort({ ids, onSort, axis, disabled }: Opts) {
  const els = useRef(new Map<string, HTMLElement>());
  const live = useRef({ ids, onSort, disabled });
  live.current = { ids, onSort, disabled };
  const landing = useRef<{ id: string; left: number; top: number } | null>(null);
  const settle = useRef<AnimationPlaybackControls | null>(null);
  const refs = useRef(new Map<string, (el: HTMLElement | null) => void>());
  const stop = useRef<(() => void) | null>(null);

  const clean = (): void => { for (const el of els.current.values()) { el.style.transition = ''; el.style.transform = ''; } };
  /** From where the finger let go to where it belongs. */
  const land = (id: string, left: number, top: number): void => {
    const el = els.current.get(id);
    if (!el) return;
    const r = el.getBoundingClientRect(), dx = left - r.left, dy = top - r.top;
    const done = (): void => { el.style.transform = ''; delete el.dataset.held; };
    settle.current?.stop();
    if (isCalm() || Math.hypot(dx, dy) < 1) { done(); return; }
    el.style.transform = `translate(${dx}px, ${dy}px)`;
    settle.current = animate(1, 0, { ...spring.snap, onUpdate: (v) => { el.style.transform = `translate(${dx * v}px, ${dy * v}px)`; }, onComplete: done });
  };
  const key = ids.join();
  useLayoutEffect(() => {
    const l = landing.current;
    if (!l) return;
    landing.current = null;
    clean();
    land(l.id, l.left, l.top);
  }, [key]); // eslint-disable-line
  useLayoutEffect(() => () => { stop.current?.(); settle.current?.stop(); }, []);

  const start = (id: string, e: Press<HTMLElement>): void => {
    if (e.button !== 0 || !e.isPrimary || live.current.disabled || stop.current) return;
    const px = e.clientX, py = e.clientY, pid = e.pointerId;
    let h: Held | null = null, frame = 0, y = py, x = px;

    const begin = (): boolean => {
      const el = els.current.get(id), all = live.current.ids, from = all.indexOf(id);
      if (!el || from < 0) return false;
      settle.current?.stop(); clean();
      const scroller = scrollerOf(el);
      h = { id, ids: all, from, to: from, dx: 0, dy: 0, scroller, scroll: scroller?.scrollTop ?? 0, boxes: all.map((i) => { const r = els.current.get(i)?.getBoundingClientRect(); return { x: r?.left ?? 0, y: r?.top ?? 0, w: r?.width ?? 0, h: r?.height ?? 0 }; }) };
      el.dataset.held = '';
      document.documentElement.style.cursor = 'grabbing';
      return true;
    };
    const place = (): void => {
      frame = 0;
      if (!h) return;
      const el = els.current.get(id);
      if (!el) return;
      // Near an edge the list scrolls along.
      if (h.scroller) {
        const r = h.scroller.getBoundingClientRect(), edge = 56, near = y < r.top + edge ? y - r.top - edge : y > r.bottom - edge ? y - r.bottom + edge : 0;
        const before = h.scroller.scrollTop;
        if (near) h.scroller.scrollTop += Math.max(-14, Math.min(14, near / 4));
        if (h.scroller.scrollTop !== before) frame = requestAnimationFrame(place);
      }
      const rolled = (h.scroller?.scrollTop ?? 0) - h.scroll, b = h.boxes[h.from];
      h.dx = axis === 'y' ? 0 : x - px; h.dy = y - py + rolled;
      el.style.transform = `translate(${h.dx}px, ${h.dy}px)`;
      const cx = b.x + b.w / 2 + h.dx, cy = b.y + b.h / 2 + h.dy;
      let to = h.to, best = Infinity;
      h.boxes.forEach((c, i) => { const d = Math.hypot(c.x + c.w / 2 - cx, (c.y + c.h / 2 - cy) * (axis === 'y' ? 1 : 1.4)); if (d < best) { best = d; to = i; } });
      if (to === h.to) return;
      h.to = to;
      const slots = moveItem(h.ids, h.from, to), calm = isCalm();
      h.ids.forEach((other, i) => {
        if (other === id) return;
        const o = els.current.get(other), s = h!.boxes[slots.indexOf(other)], c = h!.boxes[i];
        if (!o) return;
        o.style.transition = calm ? '' : 'transform 0.2s cubic-bezier(0.2, 0.9, 0.25, 1)';
        o.style.transform = s === c ? '' : `translate(${s.x - c.x}px, ${s.y - c.y}px)`;
      });
    };
    const onMove = (m: PointerEvent): void => {
      if (m.pointerId !== pid) return;
      x = m.clientX; y = m.clientY;
      if (!h && (Math.hypot(x - px, y - py) < 6 || !begin())) return;
      m.preventDefault();
      frame ||= requestAnimationFrame(place);
    };
    const end = (keep: boolean): void => {
      off();
      if (!h) return;
      const el = els.current.get(id), r = el?.getBoundingClientRect(), { ids: was, from, to } = h;
      // The click that follows a drag is not a click.
      const eat = (c: MouseEvent): void => { c.stopPropagation(); c.preventDefault(); };
      window.addEventListener('click', eat, { capture: true, once: true });
      setTimeout(() => window.removeEventListener('click', eat, true), 0);
      if (!r) { clean(); return; }
      if (keep && to !== from && was.join() === live.current.ids.join()) { landing.current = { id, left: r.left, top: r.top }; live.current.onSort(moveItem(was, from, to)); } else { clean(); land(id, r.left, r.top); }
    };
    const onUp = (u: PointerEvent): void => { if (u.pointerId === pid) end(u.type === 'pointerup'); };
    const onKey = (k: KeyboardEvent): void => { if (k.key === 'Escape' && h) { k.stopPropagation(); k.preventDefault(); end(false); } };
    const off = (): void => {
      stop.current = null; cancelAnimationFrame(frame); document.documentElement.style.cursor = '';
      window.removeEventListener('pointermove', onMove); window.removeEventListener('pointerup', onUp); window.removeEventListener('pointercancel', onUp); window.removeEventListener('keydown', onKey, true);
    };
    stop.current = off;
    window.addEventListener('pointermove', onMove, { passive: false }); window.addEventListener('pointerup', onUp); window.addEventListener('pointercancel', onUp); window.addEventListener('keydown', onKey, true);
  };

  return {
    /** Put on the element that moves. */
    ref: (id: string) => {
      let f = refs.current.get(id);
      if (!f) { f = (el) => { if (el) els.current.set(id, el); else els.current.delete(id); }; refs.current.set(id, f); }
      return f;
    },
    start,
    /** Keyboard: Alt with an arrow. Returns true when it was one. */
    nudge: (id: string, dir: 1 | -1): boolean => {
      const all = live.current.ids, from = all.indexOf(id), to = from + dir;
      if (live.current.disabled || from < 0 || to < 0 || to >= all.length) return false;
      live.current.onSort(moveItem(all, from, to));
      return true;
    },
  };
}
