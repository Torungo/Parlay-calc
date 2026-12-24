/** The keyboard. Keys work everywhere except while I type, and a button that I reached with the keyboard keeps Enter and Space for itself. */
import { useEffect, type RefObject } from 'react';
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
    open.push(close); document.addEventListener('pointerdown', off, true); return () => { open.splice(open.indexOf(close), 1); document.removeEventListener('pointerdown', off, true); };
  }, [on]); // eslint-disable-line
}

const typing = (e: Element | null): boolean => e instanceof HTMLInputElement || e instanceof HTMLTextAreaElement || e instanceof HTMLSelectElement;
export function useKeys(): void {
  useEffect(() => {
    const on = (e: KeyboardEvent): void => {
      const s = useStore.getState(), at = document.activeElement, seek = (e.key === 'k' || e.key === 'K') && (e.ctrlKey || e.metaKey);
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
    window.addEventListener('keydown', on); window.addEventListener('click', click);
    return () => { window.removeEventListener('keydown', on); window.removeEventListener('click', click); };
  }, []);
}
