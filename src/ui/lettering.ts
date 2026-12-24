/**
 * The big lines, and how they change: the old letters are pushed together against one margin while the new ones stretch open from the other, line after
 * line, so the block is full from edge to edge at every moment. All of it is worked out once, before it starts. What moves are finished pictures of the
 * lines, only ever transformed: the browser can do that beside everything else, so it stays smooth while a record is being turned or a cover arrives.
 */
import { fit } from '../core/fit';
import { widest, type Block, type Line } from './set';

/** Of the display face, in font sizes: how tall capitals are, and how far below the top of a line without height its baseline lies. */
export const CAP = 0.6875, BASELINE = 0.2775;
const TIME = 380, LATER = 52, FRAMES = 16, HURRY = 480;
const pushed = (n: number, f: (t: number) => Keyframe): Keyframe[] => Array.from({ length: n }, (_, i) => f(i / (n - 1)));
/** stretch: as above. open: there was nothing before. cut: at once. settle: the line of that part comes from somewhere else on the page. spin: the last line runs through others before it comes to rest. */
export type How = { way: 'stretch' | 'open' | 'cut' } | { way: 'settle'; part: number; y: number; size: number } | { way: 'spin'; through: readonly string[]; seconds: number };
type Span = { top: number; foot: number };
type Row = { el: HTMLElement; line: Line };

const push = (t: number): number => (t <= 0 ? 0 : t >= 1 ? 1 : 1 - (1 - t) ** 2.6), glide = (t: number): number => (t < 0.35 ? (t / 0.35) ** 2 * 0.35 : 1 - ((1 - t) / 0.65) ** 2 * 0.65);
const mix = (a: number, b: number, t: number): number => a + (b - a) * t;

/** The rest of the line behind a very short name: grooves, from the last letter to the margin. Here they are 1 px wide, and `lie` stretches them to where they belong. */
const GROOVES = 7, TALL = GROOVES * 2 - 1;
function grooves(line: Line): HTMLElement { const el = document.createElement('i'); el.dataset.part = String(line.part); el.style.height = `${TALL}px`; return el; }
const lie = (l: Line, x: number, width: number, y: number, tall = 1): { transform: string } => { const from = x + width * (l.share + 0.03), h = CAP * l.size * tall; return { transform: `translate(${from.toFixed(2)}px,${(y - h).toFixed(2)}px) scale(${Math.max(0, x + width - from).toFixed(2)},${(h / TALL).toFixed(4)})` }; };

/** One line as it is set for good, `width` wide with its ink starting at `x` and its baseline at `y`. The letters change their own width, and only when they are as wide as they go they are pulled. */
function pose(text: string, size: number, x: number, width: number, y: number): { transform: string; fontVariationSettings: string } {
  const f = fit(text, width, { min: size, max: size }), pull = f.wdth >= 150 ? Math.max(1, widest(text, width) / size) : 1;
  return { transform: `translate(${(x - f.shift * pull).toFixed(2)}px,${(y - BASELINE * size).toFixed(2)}px) scale(${((f.size / size) * pull).toFixed(4)},${(f.size / size).toFixed(4)})`, fontVariationSettings: `"wdth" ${f.wdth}` };
}
export const rest = (l: Line): Record<string, string> => ({ fontSize: `${l.size}px`, fontVariationSettings: `"wdth" ${l.wdth}`, transform: `translate(${-l.shift}px,${l.y - BASELINE * l.size}px)${l.pull > 1 ? ` scaleX(${l.pull})` : ''}` });
/** A line that is `full` wide at rest, squeezed into `width` from `x` on, its baseline at `y`, and `tall` times its usual height. */
function lean(l: Line, full: number, x: number, width: number, y: number, tall: number): { transform: string } {
  const q = Math.max(0.5, width) / full, k = Math.max(0.02, tall); return { transform: `translate(${(x - l.shift * q).toFixed(2)}px,${(y - BASELINE * l.size * k).toFixed(2)}px) scale(${(l.pull * q).toFixed(4)},${k.toFixed(4)})` };
}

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
  private wheel: HTMLElement | null = null; private full = 1;
  constructor(readonly root: HTMLElement) {}
  private at(r: Row, x: number, width: number, y: number, tall = 1): Keyframe { return r.el.tagName === 'I' ? lie(r.line, x, width, y, tall) : lean(r.line, this.full, x, width, y, tall); }

  /** Which parts wait in the background. */
  dim(is: (part: number) => boolean): void { for (const { el, line } of this.rows) el.toggleAttribute('data-dim', is(line.part)); }

  /** `dir` 1: the new lines come from the right, as when I flip forward. -1: from the left. */
  set(block: Block, width: number, dir: 1 | -1, how: How): void {
    const hurry = this.clock !== null && this.clock.playState !== 'finished' && this.clock.playState !== 'idle', was = this.rows, old = was.map((r) => r.line);
    for (const g of this.gone) g.remove();
    this.full = width; this.gone = []; this.wheel?.remove(); this.wheel = null;
    this.rows = block.lines.flatMap((line) => {
      const el = document.createElement('span'); el.textContent = line.text; el.dataset.part = String(line.part); Object.assign(el.style, rest(line)); if (line.share === 1) return [{ el, line }];
      const g = grooves(line); Object.assign(g.style, lie(line, 0, width, line.y)); return [{ el, line }, { el: g, line }];
    });
    this.root.append(...this.rows.map((r) => r.el));
    const same = was.length === this.rows.length && was.every((r, i) => r.line.text === this.rows[i].line.text);
    if (how.way === 'cut' || same || !width) { for (const r of was) r.el.remove(); return; }
    this.clock = this.root.animate([{ opacity: 1 }, { opacity: 1 }], HURRY);
    if (how.way === 'spin') { const last = block.lines[block.lines.length - 1].part, text = was.filter((r) => r.line.part === last).map((r) => r.line.text).join(' '); for (const r of was.filter((x) => x.line.part === last)) { r.el.remove(); was.splice(was.indexOf(r), 1); } this.spin([text, ...how.through], width, how.seconds); }
    if ((how.way === 'stretch' || how.way === 'spin') && was.length) { // words that stay only move to their new place and size
      const words = (rows: Row[], part: number): string => rows.filter((r) => r.line.part === part).map((r) => r.line.text).join('\n'), time = hurry ? 170 : TIME;
      const stay = this.rows.filter((r) => words(was, r.line.part) === words(this.rows, r.line.part));
      for (const r of stay) { const l = r.line, a = was.find((x) => x.line.part === l.part && x.line.text === l.text && x.el.tagName === r.el.tagName); if (!a) continue; a.el.remove(); was.splice(was.indexOf(a), 1); if (a.line.y !== l.y || a.line.size !== l.size) r.el.animate(pushed(8, (t) => { const q = hurry ? push(t) : glide(t); return this.at(r, 0, width, mix(a.line.y, l.y, q), mix(a.line.size / l.size, 1, q)); }), { duration: time }); }
      const fresh = this.rows.filter((r) => !stay.includes(r) && (how.way !== 'spin' || r !== this.rows[this.rows.length - 1]));
      if (!hurry) { this.stretch(was, fresh, old, width, dir); return; }
      for (const r of was) r.el.remove();
      for (const r of fresh) r.el.animate([this.at(r, dir > 0 ? width * 0.07 : 0, width * 0.93, r.line.y), this.at(r, dir > 0 ? width * 0.018 : 0, width * 0.982, r.line.y), this.at(r, 0, width, r.line.y)], { duration: 170, easing: 'linear' }); // faster than the letters can stretch: they are there at once, and only lean
      return;
    }
    for (const r of was) r.el.remove();
    if (how.way === 'settle') this.settle(width, how); else this.open(width);
  }
  /** Like the reel of a fruit machine, while the planet spins. */
  private spin(texts: readonly string[], width: number, seconds: number): void {
    const row = this.rows[this.rows.length - 1]; if (!row) return;
    const l = row.line, pitch = l.size * 1.02, all = [...texts, l.text], roof = l.size * 0.9, wheel = document.createElement('div'), strip = document.createElement('div');
    wheel.className = 'wheel'; Object.assign(wheel.style, { top: `${l.y - roof}px`, height: `${l.size * 1.2}px` }); wheel.append(strip); row.el.style.visibility = 'hidden';
    all.forEach((text, i) => { const el = document.createElement('span'); el.textContent = text; Object.assign(el.style, { fontSize: `${l.size}px` }, pose(text, l.size, 0, width, roof + i * pitch)); strip.append(el); });
    this.root.append(wheel); this.wheel = wheel;
    strip.animate([{ transform: 'none' }, { transform: `translateY(${-(all.length - 1) * pitch}px)` }], { duration: seconds * 1000, easing: 'cubic-bezier(0.2, 0.45, 0.25, 1)', fill: 'forwards' }).onfinish = () => { row.el.style.visibility = ''; wheel.remove(); };
  }

  private stretch(was: Row[], fresh: Row[], old: Line[], width: number, dir: 1 | -1): void {
    const now = this.rows.map((r) => r.line), turn = [...new Set([...was, ...fresh].map((r) => r.line.part))].sort((a, b) => a - b), all = TIME + LATER * Math.max(0, turn.length - 1), gap = width * 0.02;
    const run = (r: Row, isNew: boolean): Animation => {
      const l = r.line, a = spanOf(old, l.part), b = spanOf(now, l.part), own = isNew ? b : a, tall = Math.max(1, own.foot - own.top);
      const frames = pushed(FRAMES, (t) => {
        const p = push((t * all - LATER * turn.indexOf(l.part)) / TIME), q = glide(t), top = mix(a.top, b.top, q), k = (mix(a.foot, b.foot, q) - top) / tall;
        const w = Math.max(0, (isNew ? p : 1 - p) * width - gap * 4 * p * (1 - p)), atRight = isNew === dir > 0;
        return this.at(r, atRight ? width - w : 0, w, top + (l.y - own.top) * k, k);
      });
      return r.el.animate(frames, { duration: all, fill: isNew ? 'backwards' : 'both' });
    };
    for (const r of fresh) run(r, true);
    for (const r of was) { const el = r.el; this.gone.push(el); run(r, false).onfinish = () => { el.remove(); }; }
  }
  /** Out of nothing, from the left margin. The first thing I see of the site. */
  private open(width: number): void {
    const parts = Math.max(1, ...this.rows.map((r) => r.line.part + 1)), time = 560, all = time + 80 * (parts - 1);
    for (const r of this.rows) r.el.animate(pushed(20, (t) => this.at(r, 0, width * push((t * all - 80 * r.line.part) / time), r.line.y)), { duration: all, fill: 'backwards' });
  }
  /** One line comes from where I chose it, and the others open. */
  private settle(width: number, from: { part: number; y: number; size: number }): void {
    for (const r of this.rows) {
      const l = r.line, comes = l.part === from.part;
      r.el.animate(pushed(FRAMES, (x) => { const t = push(x); return comes ? this.at(r, 0, width, mix(from.y, l.y, t), mix(from.size / l.size, 1, t)) : this.at(r, 0, width * t, l.y); }), { duration: TIME, fill: 'backwards' });
    }
  }
}
