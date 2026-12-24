/**
 * Stretches words to a width. The display face has a width axis from 50 to 150, so a line can be made exactly as wide as the one above it.
 * Nothing here touches the page's layout: words are measured on a small canvas, once, and remembered.
 */
const STEPS = [[50, 'ultra-condensed'], [75, 'condensed'], [100, 'normal'], [125, 'expanded'], [150, 'extra-expanded']] as const;
export type Fit = {
  /** px */ size: number;
  /** 50..150, for font-variation-settings: "wdth" n. (font-stretch would do too, but Chrome rounds it to quarters, and the line ends a few pixels off.) */ wdth: number;
  /** px to move the line left, so that the ink and not the letter's empty side stands on the margin */ shift: number;
};
type Ink = { left: number; width: number }[]; // at 1px, for each step
let pen: CanvasRenderingContext2D | OffscreenCanvasRenderingContext2D | null = null, ready = false;
const seen = new Map<string, Ink>();

/** Call once before the first fit. Resolves when the display face can be measured, at the latest after three seconds. */
export async function loadDisplay(weight = 850): Promise<void> {
  await Promise.race([Promise.all(STEPS.map(([, word]) => document.fonts.load(`${weight} ${word} 100px "Anybody Variable"`))), new Promise((r) => setTimeout(r, 3000))]).catch(() => {});
  seen.clear(); ready = true;
}
export const displayReady = (): boolean => ready;
/** The CSS font for a canvas. Canvas only knows the named widths, so pick the step and scale the rest: see `drawLine`. */
export const canvasFont = (size: number, step: string, weight = 850): string => `${weight} ${step} ${size}px "Anybody Variable", "Arial Black", sans-serif`;

function ink(text: string, weight: number): Ink {
  const key = `${weight}|${text}`; let m = seen.get(key); if (m) return m;
  pen ??= typeof document === 'undefined' ? new OffscreenCanvas(8, 8).getContext('2d')! : document.createElement('canvas').getContext('2d')!; pen.textRendering = 'geometricPrecision'; // as the page sets it: without this, Japanese kerning is left out
  m = STEPS.map(([, word]) => { pen!.font = canvasFont(200, word, weight); const t = pen!.measureText(text); return { left: -t.actualBoundingBoxLeft / 200, width: Math.max(0.01, (t.actualBoundingBoxLeft + t.actualBoundingBoxRight) / 200) }; });
  if (seen.size > 4000) seen.clear();
  seen.set(key, m); return m;
}
/**
 * The size and width at which `text` is exactly `width` wide. `min` and `max` limit the size. `like` is the width the letters would rather have.
 * A word that is too short even at its widest stays short; one that is too long even at its narrowest gets smaller than `min`.
 */
export function fit(text: string, width: number, { min = 0, max = Infinity, like = 104, weight = 850 }: { min?: number; max?: number; like?: number; weight?: number } = {}): Fit {
  const m = ink(text, weight), at = (w: number): number => { const i = Math.min(3, Math.max(0, Math.floor((w - 50) / 25))), t = (w - STEPS[i][0]) / 25; return m[i].width + (m[i + 1].width - m[i].width) * t; };
  let size = Math.min(max, Math.max(min, width / at(like)));
  if (at(50) * size > width) size = width / at(50);
  let lo = 50, hi = 150;
  if (at(150) * size <= width) lo = 150; else for (let k = 0; k < 18; k++) { const mid = (lo + hi) / 2; if (at(mid) * size > width) hi = mid; else lo = mid; }
  const i = Math.min(3, Math.max(0, Math.floor((lo - 50) / 25))), t = (lo - STEPS[i][0]) / 25;
  return { size, wdth: Math.round(lo * 10) / 10, shift: (m[i].left + (m[i + 1].left - m[i].left) * t) * size };
}
/** Writes a fitted line on a canvas. `x` is the left edge of the ink, `y` the baseline. */
export function drawLine(c: CanvasRenderingContext2D | OffscreenCanvasRenderingContext2D, text: string, x: number, y: number, width: number, f: Fit, weight = 850): void {
  const [, word] = STEPS.reduce((a, b) => (Math.abs(b[0] - f.wdth) < Math.abs(a[0] - f.wdth) ? b : a));
  c.save(); c.font = canvasFont(f.size, word, weight); c.textBaseline = 'alphabetic'; c.textAlign = 'left';
  const t = c.measureText(text), w = t.actualBoundingBoxLeft + t.actualBoundingBoxRight, k = f.wdth >= 149.9 && w < width ? 1 : width / w; // the nearest named width, then the last few percent by scaling
  c.translate(x, y); c.scale(k, 1); c.fillText(text, t.actualBoundingBoxLeft, 0); c.restore();
}
