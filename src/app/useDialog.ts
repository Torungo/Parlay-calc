import { useEffect, type KeyboardEvent, type RefObject } from 'react';

/** Hands the keyboard back after something closed. A closing animation may end late, so never take it from where I am by then. */
export function giveBack(to: HTMLElement | null, from?: HTMLElement | null): void {
  const now = document.activeElement;
  if (to?.isConnected && to !== document.body && (!now || now === document.body || from?.contains(now))) to.focus({ preventScroll: true });
}

const FOCUSABLE = 'button:not(:disabled), [href], input:not(:disabled), select, textarea, [tabindex]:not([tabindex="-1"])';
const inside = (el: HTMLElement) => [...el.querySelectorAll<HTMLElement>(FOCUSABLE)].filter((x) => x.tabIndex >= 0 && x.offsetParent !== null);

/** Focus goes in when it opens, stays in while it is open and returns to where it was. Spread the result on the dialog. */
export function useDialog(ref: RefObject<HTMLElement | null>, onClose: () => void) {
  useEffect(() => {
    const before = document.activeElement as HTMLElement | null;
    const el = ref.current;
    if (el && !el.contains(document.activeElement)) (el.querySelector<HTMLElement>('[data-first]') ?? el).focus({ preventScroll: true });
    return () => giveBack(before, el);
  }, [ref]);
  return {
    role: 'dialog', 'aria-modal': true, tabIndex: -1,
    onKeyDown: (e: KeyboardEvent) => {
      if (e.key === 'Escape') { e.stopPropagation(); onClose(); return; }
      if (e.key !== 'Tab' || !ref.current) return;
      const list = inside(ref.current);
      if (!list.length) return;
      const at = list.indexOf(document.activeElement as HTMLElement);
      const to = e.shiftKey ? (at <= 0 ? list.length - 1 : null) : at === list.length - 1 || at < 0 ? 0 : null;
      if (to !== null) { e.preventDefault(); list[to].focus(); }
    },
  } as const;
}
