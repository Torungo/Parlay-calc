/**
 * The big lines, and how they change: the old letters are pushed together against one margin while the new ones stretch open from the other, line after
 * line, so the block is full from edge to edge at every moment. All of it is worked out once, before it starts, and then run by the browser.
 */
import { fit } from '../core/fit';
import { widest, type Block, type Line } from './set';

/** Of the display face, in font sizes: how tall capitals are, and how far below the top of a line without height its baseline lies. */
export const CAP = 0.6875, BASELINE = 0.2775;
const TIME = 380, LATER = 52, FRAMES = 16, HURRY = 480;
/** stretch: as above. open: there was nothing before. settle: the line `from.part` comes from somewhere else on the page. cut: at once. */
export type How = { way: 'stretch' | 'open' | 'cut' } | { way: 'settle'; part: number; y: number; size: number };
type Span = { top: number; foot: number };
type Row = { el: HTMLSpanElement; line: Line };

const push = (t: number): number => (t <= 0 ? 0 : t >= 1 ? 1 : 1 - (1 - t) ** 2.6), glide = (t: number): number => (t < 0.35 ? (t / 0.35) ** 2 * 0.35 : 1 - ((1 - t) / 0.65) ** 2 * 0.65);
const mix = (a: number, b: number, t: number): number => a + (b - a) * t;

/** One line, `width` wide with its ink starting at `x`, its baseline at `y`, and `tall` times its usual height. First the letters change their own width, and only when they are as narrow or as wide as they go they are squeezed or pulled. */
export function pose(l: Pick<Line, 'text' | 'size'>, x: number, width: number, y: number, tall = 1): { transform: string; fontVariationSettings: string } {
  const k = Math.max(0.02, tall), w = Math.max(0.5, width) / k, f = fit(l.text, w, { min: l.size, max: l.size }), pull = f.wdth >= 150 ? Math.max(1, widest(l.text, w) / l.size) : 1;
  return { transform: `translate(${(x - f.shift * k * pull).toFixed(2)}px,${(y - BASELINE * l.size * k).toFixed(2)}px) scale(${((f.size / l.size) * k * pull).toFixed(4)},${k.toFixed(4)})`, fontVariationSettings: `"wdth" ${f.wdth}` };
}
export const rest = (l: Line): Record<string, string> => ({ fontSize: `${l.size}px`, fontVariationSettings: `"wdth" ${l.wdth}`, transform: `translate(${-l.shift}px,${l.y - BASELINE * l.size}px)${l.pull > 1 ? ` scaleX(${l.pull})` : ''}` });

/** Where the lines of one part stand. A part that is not there has no height, at the place where it would be. */
function spanOf(lines: Line[], part: number): Span {
  const own = lines.filter((l) => l.part === part); if (own.length) return { top: own[0].y - CAP * own[0].size, foot: own[own.length - 1].y };
  const above = lines.filter((l) => l.part < part).pop(), below = lines.find((l) => l.part > part), y = above ? above.y : below ? below.y - CAP * below.size : 0; return { top: y, foot: y };
}

export class Lettering {
  private rows: Row[] = [];
  private gone: HTMLElement[] = [];
  /** Runs a little longer than a change does. While it runs, the next change is in a hurry. */
  private clock: Animation | null = null;
  constructor(private readonly root: HTMLElement) {}

  /** Which parts wait in the background. */
  dim(is: (part: number) => boolean): void { for (const { el, line } of this.rows) el.toggleAttribute('data-dim', is(line.part)); }

  /** `dir` 1: the new lines come from the right, as when I flip forward. -1: from the left. */
  set(block: Block, width: number, dir: 1 | -1, how: How): void {
    const hurry = this.clock !== null && this.clock.playState !== 'finished' && this.clock.playState !== 'idle', was = this.rows;
    for (const g of this.gone) g.remove();
    this.gone = [];
    this.rows = block.lines.map((line) => {
      const el = document.createElement('span'); el.textContent = line.text; el.dataset.part = String(line.part); Object.assign(el.style, rest(line)); return { el, line };
    });
    this.root.append(...this.rows.map((r) => r.el));
    const same = was.length === this.rows.length && was.every((r, i) => r.line.text === this.rows[i].line.text);
    if (how.way === 'cut' || same || !width) { for (const r of was) r.el.remove(); return; }
    this.clock = this.root.animate([{ opacity: 1 }, { opacity: 1 }], HURRY);
    if (hurry && how.way === 'stretch') { // faster than the letters can stretch: they are there at once, and only lean
      for (const r of was) r.el.remove();
      for (const { el, line: l } of this.rows) el.animate([pose(l, dir > 0 ? width * 0.07 : 0, width * 0.93, l.y), pose(l, dir > 0 ? width * 0.018 : 0, width * 0.982, l.y), { offset: 1 }], { duration: 170, easing: 'linear' });
      return;
    }
    if (how.way === 'open' || !was.length) { for (const r of was) r.el.remove(); this.open(width); return; }
    if (how.way === 'settle') { for (const r of was) r.el.remove(); this.settle(width, how); return; }
    this.stretch(was, width, dir);
  }

  private stretch(was: Row[], width: number, dir: 1 | -1): void {
    const old = was.map((r) => r.line), now = this.rows.map((r) => r.line), parts = Math.max(0, ...old.map((l) => l.part), ...now.map((l) => l.part)) + 1, all = TIME + LATER * (parts - 1), gap = width * 0.02;
    const run = ({ el, line: l }: Row, isNew: boolean): Animation => {
      const a = spanOf(old, l.part), b = spanOf(now, l.part), own = isNew ? b : a, tall = Math.max(1, own.foot - own.top);
      const frames = Array.from({ length: FRAMES }, (_, i) => {
        const t = i / (FRAMES - 1), p = push((t * all - LATER * l.part) / TIME), q = glide(t), top = mix(a.top, b.top, q), k = (mix(a.foot, b.foot, q) - top) / tall;
        const w = Math.max(0, (isNew ? p : 1 - p) * width - gap * 4 * p * (1 - p)), atRight = isNew === dir > 0;
        return pose(l, atRight ? width - w : 0, w, top + (l.y - own.top) * k, k);
      });
      return el.animate(frames, { duration: all, fill: isNew ? 'backwards' : 'both' });
    };
    for (const r of this.rows) run(r, true);
    for (const r of was) { const el = r.el; this.gone.push(el); run(r, false).onfinish = () => { el.remove(); }; }
  }
  /** Out of nothing, from the left margin. The first thing I see of the site. */
  private open(width: number): void {
    const parts = Math.max(1, ...this.rows.map((r) => r.line.part + 1)), time = 560, all = time + 80 * (parts - 1);
    for (const { el, line: l } of this.rows) el.animate(Array.from({ length: 20 }, (_, i) => pose(l, 0, width * push(((i / 19) * all - 80 * l.part) / time), l.y)), { duration: all, fill: 'backwards' });
  }
  /** One line comes from where I chose it, and the others open. */
  private settle(width: number, from: { part: number; y: number; size: number }): void {
    for (const { el, line: l } of this.rows) {
      const time = 380; if (l.part !== from.part) { el.animate(Array.from({ length: FRAMES }, (_, i) => pose(l, 0, width * push(i / (FRAMES - 1)), l.y)), { duration: time, fill: 'backwards' }); continue; }
      el.animate(Array.from({ length: FRAMES }, (_, i) => { const t = push(i / (FRAMES - 1)); return pose(l, 0, width, mix(from.y, l.y, t), mix(from.size / l.size, 1, t)); }), { duration: time, fill: 'backwards' });
    }
  }
}
