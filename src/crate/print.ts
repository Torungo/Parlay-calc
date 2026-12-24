/**
 * Everything that is printed: sleeves for records without a picture, the backs with the track list, the labels on the discs.
 * Set in the site's own stretched type, on colored paper, with one or two inks, the way small labels do it when there is no money for a photo.
 * The record's id chooses paper, inks and layout, so a record always looks the same.
 */
import type { Rec, Tones, Track } from '@shared/types';
import { drawLine, fit, type Fit } from '../core/fit';
import { TAU } from '../core/math';
import { css, fromLch, toLch } from '../core/mood';
import { random } from './pixels';
import type { Kind } from './pictures.worker';

/** Paper, ink, second ink. */
const SETS: readonly (readonly [paper: number, ink: number, second: number])[] = [
  [0xe8dcc4, 0x1d1815, 0xd4452c], [0xd9a13b, 0x231a14, 0xb23320], [0xef8e74, 0x1f2c58, 0xf7e7d3], [0x8dbdc2, 0x5c1820, 0xf4ead6], [0x1f5a46, 0xf1e6ce, 0xee8a3a], [0x24439b, 0xf4ead4, 0xf2b632], [0x171412, 0xe3a63f, 0xf1e7d2], [0xc5351f, 0xf5ead5, 0x1c1513],
  [0xc79c69, 0x2b1b13, 0xf3e6cd], [0xe7692b, 0x1c2033, 0xf7ead2], [0xefe8d9, 0x0e6468, 0xec7f37], [0x74803a, 0xf3ead2, 0x2a2414], [0xf0c53a, 0xb52a20, 0x1e1712], [0x3a2a25, 0xe98f6b, 0xf0e2cb], [0xb9d0b2, 0x20352c, 0xcf4a2e], [0x6d1f28, 0xf0b7a0, 0xf6ead7],
];
const seedOf = (id: number): number => Math.imul(id ^ (id >>> 13), 0x9e3779b1) >>> 0;
const setOf = (rec: Rec) => SETS[seedOf(rec.id) % SETS.length];
/** What the room takes from a designed sleeve. */
export const tonesFor = (rec: Rec): Tones => { const [paper, ink, second] = setOf(rec), strong = [paper, second, ink].sort((a, b) => toLch(b)[1] - toLch(a)[1]); return [strong[0], strong[1], strong[2]]; };

/** Plain board, as it comes from the mill: what a sleeve looks like before its picture is there. */
const BOARDS = [0xb9a78a, 0xcdbf9f, 0xa8977c, 0xc4b7a2, 0x9d917f, 0xbca27c, 0xd2c6ad] as const;
export const paperFor = (rec: Rec): number => BOARDS[seedOf(rec.id) % BOARDS.length];

const S = 720;
type Pen = CanvasRenderingContext2D;
let pen: Pen | null = null;
const TEXT = '"Instrument Sans Variable", system-ui, sans-serif';

/** What is left of a line of type when it is measured: how it is stretched, and how far it reaches above and below its foot. */
type Line = { text: string; f: Fit; up: number; down: number };
/** These letters all have the same height; others have to be measured. */
const LATIN = /^[\p{Script=Latin}\p{N}\p{P}\p{S}\s]+$/u;
function line(c: Pen, text: string, w: number, like: number, max: number): Line {
  const f = fit(text, w, { like, max }); if (LATIN.test(text)) return { text, f, up: f.size * 0.7, down: 0 };
  c.font = `850 ${f.size}px "Anybody Variable", "Arial Black", sans-serif`; const t = c.measureText(text); return { text, f, up: t.actualBoundingBoxAscent, down: Math.max(0, t.actualBoundingBoxDescent) };
}
/** Breaks words into `k` lines that are as equally long as they can be. */
export function breakInto(words: readonly string[], k: number): string[] {
  if (k <= 1) return [words.join(' ')];
  let best: string[] = [], least = Infinity;
  for (let i = 1; i <= words.length - k + 1; i++) { const rest = breakInto(words.slice(i), k - 1), all = [words.slice(0, i).join(' '), ...rest], cost = Math.max(...all.map((l) => l.length)) * 100 - Math.min(...all.map((l) => l.length)); if (cost < least) { least = cost; best = all; } }
  return best;
}
/** Words as a solid block, every line as wide as the others, `h` high altogether. Of all ways to break them it takes the one whose letters are stretched least. */
function block(c: Pen, text: string, w: number, h: number, gap: number, most = 6): Line[] {
  const words = text.trim().split(/\s+/).slice(0, 14); let best: Line[] = [], cost = Infinity;
  for (let k = 1; k <= Math.min(most, words.length); k++) {
    const rows = breakInto(words, k), high = (ls: Line[]) => ls.reduce((n, l) => n + l.up + l.down, gap * (k - 1));
    let lo = 50, hi = 150, ls = rows.map((r) => line(c, r, w, 100, h)); // narrower letters are taller
    for (let i = 0; i < 9; i++) { const mid = (lo + hi) / 2; ls = rows.map((r) => line(c, r, w, mid, h)); if (high(ls) > h) lo = mid; else hi = mid; }
    const off = Math.abs(high(ls) - h) / h, bent = Math.abs(Math.log(hi / 92)), uneven = Math.max(...ls.map((l) => l.f.size)) / Math.min(...ls.map((l) => l.f.size)), it = off * 4 + bent + uneven * 0.06;
    if (it < cost) { cost = it; best = ls; }
  }
  const over = best.reduce((n, l) => n + l.up + l.down, gap * (best.length - 1)) / h;
  return over > 1.02 ? best.map((l) => ({ ...l, f: { ...l.f, size: l.f.size / over }, up: l.up / over, down: l.down / over })) : best;
}
const heightOf = (ls: readonly Line[], gap: number): number => ls.reduce((n, l) => n + l.up + l.down, gap * (ls.length - 1));
function put(c: Pen, ls: readonly Line[], x: number, y: number, w: number, gap: number): number { for (const l of ls) { y += l.up; drawLine(c, l.text, x, y, w, l.f); y += l.down + gap; } return y - gap; }
const small = (c: Pen, text: string, x: number, y: number, size = 19, align: CanvasTextAlign = 'left', max = S): void => { c.font = `600 ${size}px ${TEXT}`; c.textAlign = align; c.textBaseline = 'alphabetic'; c.fillText(text, x, y, max); c.textAlign = 'left'; };
/** Label and number, left and right. Only what is known. */
function foot(c: Pen, rec: Rec, y: number, x0 = 40, x1 = S - 40): void { if (rec.label) small(c, rec.label, x0, y, 19, 'left', (x1 - x0) * 0.6); const right = [rec.catno, rec.year].filter(Boolean).join('   '); if (right) small(c, right, x1, y, 19, 'right', (x1 - x0) * 0.4); }

/** As much of a text as fits, and three dots. */
function cut(c: Pen, text: string, size: number, max: number): string { c.font = `600 ${size}px ${TEXT}`; if (c.measureText(text).width <= max) return text; let n = text.length; while (n > 1 && c.measureText(`${text.slice(0, n)}…`).width > max) n--; return `${text.slice(0, n).trimEnd()}…`; }

type Print = (c: Pen, rec: Rec, artist: string, title: string, ink: string, second: string, r: () => number, over: GlobalCompositeOperation) => void;
const LAYOUTS: readonly Print[] = [
  // All type, edge to edge.
  (c, rec, artist, title, ink, second, r) => {
    const x = 36, w = S - 72, top = r() < 0.5, a = block(c, artist, w, 392, 16), b = block(c, title, w, 186, 14, 3), ha = heightOf(a, 16), hb = heightOf(b, 14), space = S - 36 - 62 - ha - hb;
    const [p, q, hp, cp, cq] = top ? [a, b, ha, ink, second] : [b, a, hb, second, ink];
    c.fillStyle = cp; put(c, p, x, 36, w, top ? 16 : 14); c.fillStyle = cq; put(c, q, x, 36 + hp + Math.max(18, space), w, top ? 14 : 16); c.fillStyle = ink; foot(c, rec, S - 26, 38, S - 38);
  },
  // The sleeve of a single, with rings around the hole and the label showing through.
  (c, rec, artist, title, ink, second, r, over) => {
    const m = S / 2, n = 2 + Math.floor(r() * 2), a = block(c, artist, S - 72, 112, 10, 2), b = block(c, title, S - 72, 84, 10, 2);
    c.save(); c.globalCompositeOperation = over; c.fillStyle = second; for (let k = n; k > 0; k--) { c.beginPath(); c.arc(m, m, 118 + k * 30, 0, TAU); c.closePath(); c.moveTo(m + 103 + k * 30, m); c.arc(m, m, 103 + k * 30, 0, TAU, true); c.closePath(); c.fill(); } c.restore();
    c.fillStyle = ink; c.beginPath(); c.arc(m, m, 116, 0, TAU); c.fill();
    c.fillStyle = second; c.beginPath(); c.arc(m, m, 104, 0, TAU); c.fill(); c.fillStyle = ink; c.beginPath(); c.arc(m, m, 11, 0, TAU); c.fill();
    c.fillStyle = ink; put(c, a, 36, 36, S - 72, 10); put(c, b, 36, S - 60 - heightOf(b, 10), S - 72, 10); foot(c, rec, S - 24, 38, S - 38);
  },
  // The title said again and again, larger each time.
  (c, rec, artist, title, ink, second, r) => {
    const w = S - 72, words = title.split(/\s+/), rows = title.length > 18 ? breakInto(words, Math.min(words.length, title.length > 34 ? 3 : 2)) : [title], ls = rows.map((t) => line(c, t, w, 96, 150)), one = heightOf(ls, 10), n = Math.max(2, Math.min(7, Math.round(560 / (one + 10)))), up = r() < 0.5;
    c.fillStyle = ink; put(c, block(c, artist, w, 44, 6, 1), 36, 36, w, 6);
    // Every time a little larger; all of them together fill the sleeve.
    const share = Array.from({ length: n }, (_, k) => 1 + (up ? k : n - 1 - k) * 0.28), sum = share.reduce((a, b) => a + b, 0), free = S - 100 - 60 - (n - 1) * 12; let y = 100;
    share.forEach((q, k) => { const high = (free * q) / sum, z = Math.min(1, high / one); c.save(); c.translate(36, y); c.scale(z, high / one); c.fillStyle = k % 2 ? second : ink; put(c, ls, 0, 0, w, 10); c.restore(); y += high + 12; });
    c.fillStyle = ink; foot(c, rec, S - 26, 38, S - 38);
  },
  // The name on its side, as tall as the sleeve.
  (c, rec, artist, title, ink, second, r) => {
    const right = r() < 0.4, a = block(c, artist, S - 72, 330, 14, 4), ha = heightOf(a, 14), x = right ? 36 : 36 + ha + 34, w = S - 72 - ha - 34, b = block(c, title, w, Math.min(300, w * 0.9), 12, 5);
    c.fillStyle = ink; c.save(); if (right) { c.translate(S - 36, 36); c.rotate(Math.PI / 2); } else { c.translate(36, S - 36); c.rotate(-Math.PI / 2); } put(c, a, 0, 0, S - 72, 14); c.restore();
    c.fillStyle = second; put(c, b, x, 36, w, 12); c.fillStyle = ink; let y = S - 40; for (const t of [rec.year, rec.catno, rec.label]) if (t) { small(c, String(t), x, y, 20, 'left', w); y -= 27; }
  },
  // One large form, and the words over it.
  (c, rec, artist, title, ink, second, r, over) => {
    const k = Math.floor(r() * 4), w = S - 72; c.save(); c.globalCompositeOperation = over; c.fillStyle = second; c.beginPath();
    if (k === 0) c.arc(S * 0.64, S * 0.4, S * 0.33, 0, TAU); else if (k === 1) { c.moveTo(0, 0); c.arc(0, 0, S * 0.86, 0, Math.PI / 2); } else if (k === 2) for (let i = 0; i < 5; i++) c.rect(S * (0.06 + i * 0.19), S * 0.06, S * 0.12, S * (0.86 - Math.abs(i - 2 + r()) * 0.17)); else { c.arc(S * 0.5, S * 0.62, S * 0.45, Math.PI, 0); c.rect(S * 0.05, S * 0.66, S * 0.9, S * 0.035); c.rect(S * 0.05, S * 0.72, S * 0.9, S * 0.02); }
    c.fill(); c.restore(); const a = block(c, artist, w, 214, 12, 3), b = block(c, title, w * 0.62, 84, 9, 2), y = S - 62 - heightOf(a, 12);
    c.fillStyle = ink; put(c, a, 36, y, w, 12); put(c, b, 36, y - 22 - heightOf(b, 9), w * 0.62, 9); foot(c, rec, S - 26, 38, S - 38);
  },
  // Almost nothing: a sticker on a plain sleeve.
  (c, rec, artist, title, _ink, second, r) => {
    const w = 372, a = block(c, artist, w - 48, 104, 9, 3), b = block(c, title, w - 48, 62, 8, 2), h = 24 + heightOf(a, 9) + 22 + heightOf(b, 8) + 52, x = r() < 0.5 ? S - w - 58 : 58, y = r() < 0.6 ? 62 : S - h - 62;
    c.save(); c.translate(x + w / 2, y + h / 2); c.rotate((r() - 0.5) * 0.07); c.translate(-w / 2, -h / 2); c.shadowColor = 'rgb(0 0 0 / 0.35)'; c.shadowBlur = 9; c.shadowOffsetY = 3; c.fillStyle = '#f3ecdd'; c.fillRect(0, 0, w, h); c.shadowColor = 'transparent';
    c.fillStyle = '#1b1714'; put(c, a, 24, 24, w - 48, 9); put(c, b, 24, 24 + heightOf(a, 9) + 22, w - 48, 8); foot(c, rec, h - 18, 25, w - 25); c.restore();
    c.strokeStyle = second; c.globalAlpha = 0.9; c.lineWidth = 7; c.strokeRect(24, 24, S - 48, S - 48); c.globalAlpha = 1;
  },
];
function sleeve(c: Pen, rec: Rec): void {
  const r = random(seedOf(rec.id) ^ 0x51ab), [paper, ink, second] = setOf(rec), light = toLch(paper)[0] > 0.56;
  c.fillStyle = css(paper); c.fillRect(0, 0, S, S);
  const upper = (s: string) => s.toLocaleUpperCase('en'); // printed matter may shout
  LAYOUTS[Math.floor(r() * LAYOUTS.length)](c, rec, upper(rec.artist), upper(rec.title.split(' / ')[0]), css(ink), css(second), r, light ? 'multiply' : 'source-over');
}

/** The back: what is on the record. Paper and ink are taken from the front. */
function back(c: Pen, rec: Rec, tones: Tones | null, tracks: readonly Track[] | null): void {
  const [, ch, h] = toLch(tones?.[0] ?? 0xb99d74), paper = css(fromLch([0.9, Math.min(ch, 0.035), h])), ink = css(fromLch([0.24, Math.min(ch, 0.06), h])), strong = css(fromLch([0.45, Math.min(ch * 1.1, 0.15), h])), x = 44, w = S - 88;
  c.fillStyle = paper; c.fillRect(0, 0, S, S); c.fillStyle = ink;
  const a = block(c, rec.artist, w, 74, 8, 2), b = block(c, rec.title, w, 58, 8, 2); let y = put(c, a, x, 46, w, 8) + 18; c.fillStyle = strong; y = put(c, b, x, y, w, 8) + 40; c.fillStyle = ink;
  if (tracks) {
    const side = (t: Track) => /^[A-Z]+/i.exec(t.position)?.[0].toUpperCase() ?? '', second = side(tracks[0]) && tracks.some((t) => side(t) !== side(tracks[0])), left = second ? tracks.filter((t) => side(t) <= 'A') : tracks.slice(0, tracks.length > 7 ? Math.ceil(tracks.length / 2) : 99), rest = tracks.filter((t) => !left.includes(t));
    const cols = rest.length ? [left, rest] : [left], cw = cols.length > 1 ? (w - 40) / 2 : w * 0.72, most = Math.max(...cols.map((l) => l.length)); let size = Math.max(13, Math.min(24, (S - 92 - y) / most / 1.62));
    // Rather a little smaller than cut off, but never too small to read.
    const room = (t: Track, z: number) => cw - z * 1.9 - (t.duration ? z * 2.4 : 0), fits = (z: number) => tracks.every((t) => cut(c, t.title, z, room(t, z)) === t.title); while (size > 17 && !fits(size)) size -= 1;
    cols.forEach((list, i) => { let ty = y + size; const tx = x + i * (cw + 40); for (const t of list) { small(c, t.position, tx, ty, size * 0.8, 'left', size * 1.7); small(c, cut(c, t.title, size, room(t, size)), tx + size * 1.9, ty, size); if (t.duration) small(c, t.duration, tx + cw, ty, size * 0.8, 'right'); ty += size * 1.62; } });
  }
  c.fillRect(x, S - 78, w, 2); foot(c, rec, S - 46, x, S - x);
}

/** The label on the disc, in the colors of the sleeve. The circle fills the whole square. */
function label(c: Pen, rec: Rec, tones: Tones | null): void {
  const [l, ch, h] = toLch(tones?.[0] ?? 0xd4452c), [, ch2, h2] = toLch(tones?.[1] ?? 0xe8dcc4), base = fromLch([Math.min(0.78, Math.max(0.42, l)), ch, h]), dark = toLch(base)[0] < 0.62, ink = css(fromLch(dark ? [0.95, 0.02, h] : [0.2, 0.03, h])), band = css(fromLch([dark ? 0.3 : 0.9, Math.min(ch2, 0.09), h2]));
  const m = S / 2; c.fillStyle = css(base); c.fillRect(0, 0, S, S); c.fillStyle = band; c.beginPath(); c.arc(m, m, m, Math.PI * 1.12, Math.PI * 1.88); c.fill();
  c.fillStyle = dark ? css(fromLch([0.95, 0.02, h2])) : css(fromLch([0.2, 0.03, h2])); const top = block(c, (rec.label ?? rec.artist).toLocaleUpperCase('en'), 370, 74, 8, 2); put(c, top, m - 185, 118, 370, 8);
  c.fillStyle = ink; const t = block(c, rec.title.split(' / ')[0], 420, 78, 8, 2), y = put(c, t, m - 210, 446, 420, 8) + 20, a = block(c, rec.artist, 340, 40, 6, 1); if (rec.label) put(c, a, m - 170, y, 340, 6);
  if (rec.catno) small(c, rec.catno, 62, m + 9, 30, 'left', 210); if (rec.year) small(c, String(rec.year), S - 62, m + 9, 30, 'right', 210);
}

/** Draws one of them. The canvas is used again for the next. null: something is still missing for it. */
export function draw(look: { rec: Rec; tones: Tones | null; tracks?: readonly Track[] | null }, kind: Kind): HTMLCanvasElement | null {
  if (kind === 'back' && look.tracks === undefined) return null;
  if (!pen) { const e = document.createElement('canvas'); e.width = e.height = S; pen = e.getContext('2d', { willReadFrequently: true })!; }
  const c = pen; c.setTransform(1, 0, 0, 1, 0, 0); c.globalAlpha = 1; c.globalCompositeOperation = 'source-over';
  if (kind === 'back') back(c, look.rec, look.tones, look.tracks!); else if (kind === 'label') label(c, look.rec, look.tones); else sleeve(c, look.rec);
  return c.canvas;
}
