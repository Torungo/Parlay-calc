/**
 * Typesetting. Fills a rectangle with a few short texts, the way lettering fills a record sleeve: every line exactly as wide as the block, all lines
 * together as tall as the block, and each line as close to the next one as its letters allow (a "y" hangs down between two letters below it).
 * Nothing here reads the page's layout: letters are measured on a small canvas, once per text.
 */
import { canvasFont, drawLine, fit } from '../core/fit';

export type Line = {
  text: string;
  /** Which of the given texts this line belongs to. */ part: number;
  size: number; wdth: number; shift: number;
  /** More than 1 when a short word has to be wider than the widest letters. */ pull: number;
  /** How much of the width the letters take. Less than 1 for a name of one or two letters: grooves fill the rest of its line. */ share: number;
  /** Baseline in px, counted from the baseline of the last line, so always 0 or less. */ y: number;
  /** How far the ink reaches above and below the baseline, px. */ up: number; down: number;
};
export type Block = { lines: Line[]; /** From the top of the ink to the last baseline. */ height: number };

/** The outline of a line: how far the ink reaches up and down in each of COLS columns, in parts of the font size. `sizes` = the font size at which the text is 1 wide, with the widest, the usual and the narrowest letters. */
type Shape = { up: Float32Array; down: Float32Array; top: number; bottom: number; sizes: readonly [wide: number, usual: number, narrow: number] };
const COLS = 80, STEP = 3, PX = 64, BASE = 72, TALL = 96, NONE = -9;
/** Widths a line may have. Narrower letters are hard to read. */
const NARROW = 56, USUAL = 100, WIDE = 150;
/** A short word may be pulled this much further than the widest letters go. */
const PULL = 1.34;
const shapes = new Map<string, Shape>(), lengths = new Map<string, number>(), blocks = new Map<string, Block>();
let pen: CanvasRenderingContext2D | null = null;
const paper = (): CanvasRenderingContext2D => {
  if (pen) return pen;
  const c = document.createElement('canvas'); c.width = COLS * STEP; c.height = TALL;
  pen = c.getContext('2d', { willReadFrequently: true })!; pen.textRendering = 'geometricPrecision'; pen.fillStyle = '#fff'; return pen;
};
/** Forget everything, because the typeface arrived. */
export const reset = (): void => { shapes.clear(); lengths.clear(); blocks.clear(); };

function shapeOf(text: string): Shape {
  let s = shapes.get(text); if (s) return s;
  const p = paper(), w = COLS * STEP; p.clearRect(0, 0, w, TALL); drawLine(p, text, 0, BASE, w, { size: PX, wdth: USUAL, shift: 0 });
  const px = p.getImageData(0, 0, w, TALL).data, up = new Float32Array(COLS).fill(NONE), down = new Float32Array(COLS).fill(NONE);
  for (let c = 0; c < COLS; c++) {
    let hi = TALL, lo = -1;
    for (let x = c * STEP; x < (c + 1) * STEP; x++) for (let y = 0; y < TALL; y++) if (px[(y * w + x) * 4 + 3] > 96) { if (y < hi) hi = y; if (y > lo) lo = y; }
    if (lo >= 0) { up[c] = (BASE - hi) / PX; down[c] = (lo + 1 - BASE) / PX; }
  }
  const at = (like: number): number => fit(text, 1000, { like }).size / 1000;
  s = { up, down, top: Math.max(0.1, ...up), bottom: Math.max(0, ...down), sizes: [at(WIDE), at(USUAL), at(NARROW)] };
  if (shapes.size > 3000) shapes.clear();
  shapes.set(text, s); return s;
}
/** The font size at which a text is `width` wide with the widest letters there are. */
export const widest = (text: string, width: number): number => shapeOf(text).sizes[0] * width;

/** From one baseline to the next, so that the ink of the two lines comes as close as `gap` and no closer. */
function pitch(a: Shape, sa: number, b: Shape, sb: number, gap: number): number {
  let d = 0;
  for (let i = 0; i < COLS; i++) { // the columns next to it count too: letters must not touch at a corner
    const down = Math.max(a.down[i], i ? a.down[i - 1] : NONE, i < COLS - 1 ? a.down[i + 1] : NONE);
    if (down > NONE && b.up[i] > NONE) d = Math.max(d, down * sa + b.up[i] * sb);
  }
  return Math.max(d, b.top * sb * 0.8) + gap;
}

/** How long a text is, roughly but quickly: enough to decide where to break it. */
function lengthOf(text: string): number {
  let n = lengths.get(text);
  if (n === undefined) { const p = paper(); p.font = canvasFont(PX, 'normal'); n = p.measureText(text).width; if (lengths.size > 6000) lengths.clear(); lengths.set(text, n); }
  return n;
}
const CJK = /[\u3040-\u30ff\u3400-\u9fff\uac00-\ud7af]/;
/** Where a text may be broken: after spaces, but no line starts with a slash, and in Japanese or Chinese between words. */
const pieces = (text: string): string[] => text.split(/(?<=\s)(?!\/)/).flatMap((w) => (w.length > 7 && CJK.test(w) && typeof Intl.Segmenter === 'function' ? [...new Intl.Segmenter(undefined, { granularity: 'word' }).segment(w)].map((s) => s.segment) : [w]));
/** Breaks a text into `n` lines that are as equal as they can be, rather after a slash or a comma than elsewhere. null = it has not enough words. */
export function breakUp(text: string, n: number, long: (s: string) => number = (s) => s.length): string[] | null {
  if (n === 1) return [text];
  const p = pieces(text); if (p.length < n) return null;
  if (p.length > 14) { // very long: fill line after line instead of trying everything
    const all = (long(text) / n) * 1.06, out = ['']; for (const w of p) { if (out.length < n && out[out.length - 1] && long(out[out.length - 1] + w) > all) out.push(''); out[out.length - 1] += w; }
    return out.length === n ? out.map((s) => s.trim()) : null;
  }
  let best: string[] | null = null, least = Infinity;
  const go = (from: number, left: number, out: string[]): void => {
    if (left > 1) { for (let to = from + 1; to <= p.length - left + 1; to++) go(to, left - 1, [...out, p.slice(from, to).join('').trim()]); return; }
    const all = [...out, p.slice(from).join('').trim()], l = all.map(long), max = Math.max(...l), cost = max - Math.min(...l) * 0.25 - (out.some((s) => /[/,:]$/.test(s)) ? max * 0.12 : 0);
    if (cost < least) { least = cost; best = all; }
  };
  go(0, n, []); return best;
}

type Piece = { text: string; part: number };
/** How the height is shared out. 0: all lines equally tall, each with its own letter width. 1: all letters equally wide, each line with its own height. In between, both can be seen. */
const EVEN = 0.75;
const gapOf = (width: number): number => width * 0.017;
/** The font size a line gets at the scale `k`, given what is usual among its neighbours. */
const sizeOf = (s: Shape, width: number, mean: number, k: number, limit = Infinity): number => { const least = (s.sizes[0] * width) / PULL; return Math.min(limit, s.sizes[2] * width, Math.max(least > limit ? 0 : least, k * (s.sizes[1] * width) ** EVEN * mean ** (1 - EVEN))); };
function place(texts: Piece[], width: number, sizes: number[], gap: number): Block {
  let y = 0; const all = texts.map((t) => shapeOf(t.text));
  const lines = texts.map((t, i): Line => {
    const f = fit(t.text, width, { min: sizes[i], max: sizes[i] }), need = Math.max(1, (all[i].sizes[0] * width) / f.size), short = need > PULL * 1.01, pull = short ? 1 : need; y += i ? pitch(all[i - 1], sizes[i - 1], all[i], sizes[i], gap) : 0;
    return { ...t, size: f.size, wdth: f.wdth, shift: f.shift * pull, pull, share: short ? 1 / need : 1, y, up: all[i].top * f.size, down: all[i].bottom * f.size };
  });
  for (const l of lines) l.y -= y;
  return { lines, height: lines.length ? y + lines[0].up : 0 };
}
function stack(texts: Piece[], width: number, height: number, loud: readonly number[]): Block {
  const all = texts.map((t) => shapeOf(t.text)), limit = height * 0.66, mean = Math.exp(all.reduce((n, s) => n + Math.log(Math.min(limit * 1.5, s.sizes[1] * width)), 0) / all.length), gap = gapOf(width), v = texts.map((t) => loud[t.part] ?? 1);
  // A quiet line never gets taller than the loud ones, however short it is.
  const sizes = (k: number): number[] => { const s = all.map((x, i) => sizeOf(x, width, mean, k * v[i], limit)), top = Math.max(0, ...s.filter((_, i) => v[i] >= 1)) || Infinity; return s.map((x, i) => (v[i] < 1 ? Math.max(Math.min(x, (all[i].sizes[0] * width) / PULL), Math.min(x, top * 0.84)) : x)); };
  const tall = (s: number[], g: number): number => all.reduce((y, x, i) => y + (i ? pitch(all[i - 1], s[i - 1], x, s[i], g) : x.top * s[0]), 0);
  let lo = 0.2, hi = 3; for (let n = 0; n < 13; n++) { const k = (lo + hi) / 2; if (tall(sizes(k), gap) > height) hi = k; else lo = k; }
  const s = sizes(lo), over = height - tall(s, gap); // what is left over goes between the lines, up to a point
  return place(texts, width, s, gap + (all.length > 1 ? Math.min(gap * 1.1, Math.max(0, over / (all.length - 1))) : 0));
}
export type Frame = {
  width: number; height: number;
  /** The most lines each text may take, 3 if left out: a long name goes to two or three when that makes the smallest line of the block larger. */ most?: number | readonly number[];
  /** How tall each may be next to the others, 1 if left out. */ loud?: readonly number[];
};
/** Sets texts into a rectangle. */
export function setBlock(texts: readonly string[], { width, height, most = 3, loud = [] }: Frame): Block {
  const id = `${width}|${height}|${most}|${loud}|${texts.join('\n')}`, known = blocks.get(id); if (known) return known;
  const ways = texts.map((t, i) => { const out: string[][] = []; for (let n = 1; n <= (typeof most === 'number' ? most : most[i] ?? 3); n++) { const b = breakUp(t, n, lengthOf); if (!b) break; out.push(b); } return out; });
  let best: Block = { lines: [], height: 0 }, top = -1;
  const go = (i: number, chosen: Piece[]): void => {
    if (i < texts.length) { for (const w of ways[i]) go(i + 1, [...chosen, ...w.map((text) => ({ text, part: i }))]); return; }
    // Few lines are better than many, a full block better than a short one, and too tall only when there is no other way.
    const b = stack(chosen, width, height, loud), least = Math.min(...b.lines.map((l) => (l.size / (loud[l.part] ?? 1)) * Math.min(1, 0.2 + l.wdth / 95)));
    const score = least * 0.86 ** (chosen.length - texts.length) * (0.6 + 0.4 * Math.min(1, b.height / height)) * (b.height > height * 1.02 ? 0.02 * (height / b.height) : 1);
    if (score > top) { top = score; best = b; }
  };
  if (texts.length) go(0, []);
  // A deep "g" or "p" in the last line lifts the block a little, so it stays clear of the small words below.
  const last = best.lines[best.lines.length - 1], lift = last ? Math.max(0, last.down - width * 0.042) : 0; if (lift) for (const l of best.lines) l.y -= lift;
  if (blocks.size > 400) blocks.clear();
  blocks.set(id, best); return best;
}
/** A long list of lines with no limit to its height, each on one line, for the reels. `like` = the size of one of them, which it keeps, so that it stays where it is while the others open around it. */
export function setColumn(texts: readonly string[], width: number, like: { index: number; size: number } | null, tall: number): Block {
  const all = texts.map(shapeOf), mean = Math.exp(all.reduce((n, s) => n + Math.log(s.sizes[1] * width), 0) / Math.max(1, all.length)), k = tall / (mean * 0.8);
  return place(texts.map((text, part) => ({ text, part })), width, all.map((s, i) => (like?.index === i ? like.size : sizeOf(s, width, mean, k))), gapOf(width) * 1.8);
}
/** Where the pen stands after `text`, at this size and width. */
export function advance(text: string, size: number, wdth: number): number {
  const p = paper(), i = Math.min(3, Math.floor((wdth - 50) / 25)), at = (n: number): number => { p.font = canvasFont(200, ['ultra-condensed', 'condensed', 'normal', 'expanded', 'extra-expanded'][n]); return p.measureText(text).width / 200; };
  const a = at(i); return (a + (at(i + 1) - a) * ((wdth - 50 - i * 25) / 25)) * size;
}
