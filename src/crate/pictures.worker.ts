/** Fetches covers, cuts the sleeve out of them, prints what has no picture, and gets it all ready for the graphics card, so that the page never waits for any of it. */
import { cropIn, cropOf, findSquare, PICTURE_H, PICTURE_W, tonesOf, type Square } from '@shared/cover';
import type { Rec, Tones, Track } from '@shared/types';
import { letters } from '../core/faces';
import { isBlank, sharpen, wear, withSmaller } from './pixels';
import { draw } from './print';

/** What a picture is for: the sleeve in the crate, the same one close up, its back, the label on the disc. */
export type Kind = 'cover' | 'large' | 'back' | 'label';
export type Order =
  /** `urls`: the first that shows something is taken. Only the first can have a known `crop`. `tones`: find out its colors too. */
  | { do: 'cover'; id: number; urls: string[]; crop: number | null; tones: boolean; size: number }
  /** `urls`: larger pictures of the same video, not all of them exist. `url`: the usual one, for when there is none. */
  | { do: 'large'; id: number; urls: string[]; url: string; size: number }
  | { do: 'print'; rec: Rec; tones: Tones | null; tracks: readonly Track[] | null; size: number; as: Kind }
  | { do: 'stop'; id: number; what: 'cover' | 'large' }
  | { do: 'wear'; size: number };
export type Answer =
  /** `which` of the addresses it came from, -1 = printed. */
  | { is: Kind; id: number; px: Uint8Array; tones: Tones | null; which: number }
  /** `why`: there is no such picture, or there is no connection right now. */
  | { is: 'nothing'; what: 'cover' | 'large'; id: number; why: 'none' | 'offline' }
  | { is: 'wear'; px: Uint8Array };

const say = (a: Answer, give: Transferable[] = []): void => postMessage(a, { transfer: give });
const running = new Map<string, AbortController>();
let pen: OffscreenCanvasRenderingContext2D | null = null;
/** One canvas for everything. Its pixels are read back each time, so it stays out of the graphics card. */
function canvas(w: number, h: number): OffscreenCanvasRenderingContext2D {
  pen ??= new OffscreenCanvas(w, h).getContext('2d', { willReadFrequently: true })!;
  if (pen.canvas.width < w) pen.canvas.width = w; if (pen.canvas.height < h) pen.canvas.height = h;
  pen.imageSmoothingQuality = 'high'; return pen;
}
async function load(url: string, signal: AbortSignal): Promise<ImageBitmap | null> {
  const r = await fetch(url, { signal, mode: 'cors', credentials: 'omit', referrerPolicy: 'no-referrer' });
  return r.ok ? await createImageBitmap(await r.blob()) : null;
}
/** Where the sleeve is in the picture of each record. Found once, then remembered. */
const squares = new Map<number, Square>();
function cut(picture: ImageBitmap | OffscreenCanvas, [x, y, s]: Square, size: number): Uint8ClampedArray {
  const c = canvas(size, size); c.drawImage(picture, x, y, s, s, 0, 0, size, size);
  const px = c.getImageData(0, 0, size, size).data; if (s < size * 0.8) sharpen(px, size, 0.55, Math.max(1, Math.round(size / s))); return px;
}

async function cover(o: Extract<Order, { do: 'cover' }>, signal: AbortSignal): Promise<void> {
  for (let which = 0; which < o.urls.length; which++) {
    const picture = await load(o.urls[which], signal); if (!picture) continue;
    const known = squares.get(o.id) ?? (which === 0 && o.crop !== null ? cropOf(o.crop) : null), c = canvas(PICTURE_W, PICTURE_H); c.drawImage(picture, 0, 0, PICTURE_W, PICTURE_H);
    const all = c.getImageData(0, 0, PICTURE_W, PICTURE_H).data, s = known ?? findSquare(all); if (isBlank(all, PICTURE_W, ...s)) { picture.close(); continue; }
    squares.set(o.id, s); const tones = o.tones ? tonesOf(all, PICTURE_W, s) : null, px = withSmaller(cut(picture, s, o.size), o.size); picture.close();
    say({ is: 'cover', id: o.id, px, tones, which }, [px.buffer]); return;
  }
  say({ is: 'nothing', what: 'cover', id: o.id, why: 'none' });
}
/** Only asked for when the usual picture has been here, so its square is known. */
async function large(o: Extract<Order, { do: 'large' }>, signal: AbortSignal): Promise<void> {
  const square = squares.get(o.id)!; let picture: ImageBitmap | null = null, at: Square | null = null;
  for (const url of o.urls) { picture = await load(url, signal); at = picture && cropIn(square, picture.width, picture.height); if (at) break; picture?.close(); }
  if (!at) { picture = await load(o.url, signal); at = square; }
  if (!picture) { say({ is: 'nothing', what: 'large', id: o.id, why: 'none' }); return; }
  const px = withSmaller(cut(picture, at, o.size), o.size); picture.close(); say({ is: 'large', id: o.id, px, tones: null, which: 0 }, [px.buffer]);
}

onmessage = async ({ data: o }: MessageEvent<Order>) => {
  if (o.do === 'stop') { running.get(o.what + o.id)?.abort(); return; }
  if (o.do === 'wear') { const px = wear(o.size); say({ is: 'wear', px }, [px.buffer]); return; }
  if (o.do === 'print') { const { rec, tracks } = o; await letters([rec.artist, rec.title, rec.label, rec.catno, ...(tracks ?? []).map((t) => t.title), 'A1'].join(' ')); const c = draw(rec, o.tones, tracks, o.as), px = withSmaller(cut(c, [0, 0, c.width], o.size), o.size); say({ is: o.as, id: rec.id, px, tones: null, which: -1 }, [px.buffer]); return; }
  const stop = new AbortController(), key = o.do + o.id; running.set(key, stop);
  try { await (o.do === 'cover' ? cover(o, stop.signal) : large(o, stop.signal)); }
  catch { if (!stop.signal.aborted) say({ is: 'nothing', what: o.do, id: o.id, why: 'offline' }); }
  if (running.get(key) === stop) running.delete(key);
};
