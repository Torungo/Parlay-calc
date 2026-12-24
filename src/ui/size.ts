/** How large things are on this screen. The big lines need their width before they can be set, so it is worked out here and handed to the style sheet, not the other way round. */
import { useEffect, useState } from 'react';
import { isWide } from '../core/director';

export type Size = {
  w: number; h: number; wide: boolean;
  /** The page's margin, the same as --edge. */ edge: number;
  /** The rectangle the big lines fill, and how far down their last baseline is. */ W: number; H: number; base: number;
};
/** On a phone, from the bottom up: the main button, then the first row of the sheet. The big lines stand on that. */
export const FOOT = 80, PEEK = 74;
export function sizeFor(w: number, h: number, safe = 0): Size {
  const edge = Math.min(56, Math.max(20, w * 0.033)), wide = isWide(w, h);
  if (!wide) { const W = Math.round(Math.min(w - 2 * edge, 560)); return { w, h, wide, edge, W, H: Math.round(Math.min(h * 0.2, W * 0.5)), base: Math.round(h - safe - FOOT - PEEK - 22) }; }
  const W = Math.round(Math.min(w * 0.41, w * 0.44 - edge, h * 0.8, 900)); return { w, h, wide, edge, W, H: Math.round(Math.min(W * 0.476, h * 0.36)), base: Math.round(h * (h < 720 ? 0.47 : 0.5)) };
}
/** Below the home bar of a phone nothing may stand. Only the style sheet knows how tall it is, so it is asked, once per size. */
function measure(): Size {
  const probe = document.createElement('div'); probe.style.cssText = 'position:fixed;visibility:hidden;padding-bottom:env(safe-area-inset-bottom)'; document.body.append(probe);
  const safe = parseFloat(getComputedStyle(probe).paddingBottom) || 0; probe.remove(); return sizeFor(innerWidth, innerHeight, safe);
}
export function useSize(): Size {
  const [s, set] = useState(measure);
  useEffect(() => {
    // The keyboard of a phone makes the window shorter. That is no reason to set everything anew.
    const on = () => { const n = measure(), t = document.activeElement; set((was) => (n.w === was.w && n.h < was.h && !n.wide && t instanceof HTMLElement && t.matches('input, textarea') ? was : n)); };
    window.addEventListener('resize', on); return () => window.removeEventListener('resize', on);
  }, []);
  return s;
}
