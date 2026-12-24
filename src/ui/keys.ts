/** The keyboard. Keys work everywhere except while I type, and a button that I reached with the keyboard keeps Enter and Space for itself. */
import { useEffect, useRef, type KeyboardEvent as Key, type RefObject } from 'react';
import { go, useStore } from '../core/store';
import * as records from '../records';
import { saveOrNot } from './record';

/** Small menus that are open. Esc closes the last one before it does anything else. */
const open: (() => void)[] = [];
/** A menu closes on Esc and on a press anywhere else. */
export function useMenu(on: boolean, box: RefObject<HTMLElement | null>, close: () => void): void {
  useEffect(() => {
    if (!on) return;
    const off = (e: Event): void => { if (!box.current?.contains(e.target as Node)) close(); };
    const at = box.current; open.push(close); document.addEventListener('pointerdown', off, true);
    return () => { open.splice(open.indexOf(close), 1); document.removeEventListener('pointerdown', off, true); if (byKey && document.activeElement === document.body) at?.querySelector<HTMLElement>('[aria-expanded]')?.focus(); };
  }, [on]); // eslint-disable-line
}
/** Up and down in an open menu, from the button that opened it on, instead of flipping records behind it. */
export const inMenu = (e: Key<HTMLElement>): void => {
  if (!e.key.startsWith('Arrow')) return;
  const all = [...e.currentTarget.querySelectorAll<HTMLElement>('.menu :is(button, input:not([hidden]))')], to = all.indexOf(e.target as HTMLElement) + (e.key === 'ArrowDown' ? 1 : e.key === 'ArrowUp' ? -1 : 0);
  if (e.key === 'ArrowDown' || e.key === 'ArrowUp') { all[Math.max(0, Math.min(all.length - 1, to))]?.focus(); e.preventDefault(); } e.stopPropagation();
};
/** The last thing I touched was the keyboard. */
let byKey = false;
/** When the thing that has the keyboard goes away with a change of view, the next one that makes sense gets it. `scene` names the view, `opener` finds what opened the picker that just closed. */
export function useFocusKept(scene: string, opener: string | null): void {
  const last = useRef<Element | null>(null), from = useRef(opener);
  useEffect(() => { const on = (e: FocusEvent) => { last.current = e.target as Element; }; document.addEventListener('focusin', on); return () => document.removeEventListener('focusin', on); }, []);
  useEffect(() => {
    const was = from.current; from.current = opener;
    if (!byKey || opener || !last.current || last.current.isConnected || (document.activeElement && document.activeElement !== document.body)) return;
    (was && document.querySelector<HTMLElement>(was) || document.querySelector<HTMLElement>('.main'))?.focus({ preventScroll: true });
  }, [scene, opener]);
}

const typing = (e: Element | null): boolean => e instanceof HTMLInputElement || e instanceof HTMLTextAreaElement || e instanceof HTMLSelectElement;
export function useKeys(): void {
  useEffect(() => {
    // `at` is where the key was pressed. The focus may have moved on already: Enter in a name lets go of the field.
    const on = (e: KeyboardEvent): void => {
      const s = useStore.getState(), at = e.target instanceof Element ? e.target : null, seek = (e.key === 'k' || e.key === 'K') && (e.ctrlKey || e.metaKey);
      if (seek) { e.preventDefault(); go.panel('search'); return; }
      if (e.defaultPrevented || e.ctrlKey || e.metaKey || e.altKey) return;
      if (e.key === 'Escape') { if (open.length) open[open.length - 1](); else if (typing(at) && s.panel !== 'search') (at as HTMLElement).blur(); else go.back(); return; }
      if (typing(at) || s.panel === 'genre' || s.panel === 'decade') return;
      if ((e.key === 'Enter' || e.key === ' ') && at?.matches('button, a, [role=option], summary')) return;
      const rec = s.deck[s.front], orbit = s.view === 'planet';
      const does: Record<string, () => void> = {
        ArrowRight: () => go.flip(1), ArrowLeft: () => go.flip(-1), ArrowUp: () => (s.view === 'record' ? undefined : go.pull()), ArrowDown: () => go.back(), Enter: () => (s.view === 'record' ? undefined : go.pull()),
        s: saveOrNot, t: go.turn, w: () => go.wall(), d: go.deal, a: go.anywhere, c: () => go.openMine(), '/': () => go.panel('search'), '?': () => go.panel('help'),
        ' ': () => { if (rec && !orbit && records.links.player(rec)) go.play(s.playing?.id === rec.id ? null : rec); else if (s.playing) go.play(null); },
      };
      if (orbit && e.key.startsWith('Arrow')) { document.querySelector<HTMLElement>('nav [data-id][tabindex="0"]')?.focus(); e.preventDefault(); return; }
      const f = does[e.key.length === 1 ? e.key.toLowerCase() : e.key]; if (!f || (e.repeat && !e.key.startsWith('Arrow'))) return;
      e.preventDefault(); f();
    };
    // After a click with the mouse the button lets go of the keyboard, so that Space and Enter belong to the record again.
    const click = (e: MouseEvent): void => { const at = document.activeElement; if (e.detail > 0 && at instanceof HTMLElement && !typing(at) && at.matches('button, a')) at.blur(); };
    const key = (): void => { byKey = true; }, hand = (): void => { byKey = false; };
    window.addEventListener('keydown', on); window.addEventListener('click', click); window.addEventListener('keydown', key, true); window.addEventListener('pointerdown', hand, true);
    return () => { window.removeEventListener('keydown', on); window.removeEventListener('click', click); window.removeEventListener('keydown', key, true); window.removeEventListener('pointerdown', hand, true); };
  }, []);
}
