/** Fetches covers, cuts the sleeve out of them and gets them ready for the graphics card, so that the page never waits for any of it. */
import { cropIn, cropOf, findSquare, tonesOf, type Square } from '@shared/cover';
import type { Tones } from '@shared/types';
import { isBlank, sharpen, wear, withSmaller } from './pixels';

/** What a picture is for: the sleeve in the crate, the same one close up, its back, the label on the disc. */
export type Kind = 'cover' | 'large' | 'back' | 'label';
export type Order =
  | { do: 'cover'; id: number; url: string; crop: number | null; tones: boolean; size: number }
  | { do: 'large'; id: number; urls: string[]; url: string; crop: number | null; size: number }
  | { do: 'drawn'; id: number; picture: ImageBitmap; size: number; as: Kind }
  | { do: 'stop'; id: number; what: 'cover' | 'large' }
  | { do: 'wear'; size: number };
export type Answer =
  | { is: Kind; id: number; px: Uint8Array; tones: Tones | null }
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
const squares = new Map<number, Square>(); // found once, used again for the large picture
function squareOf(id: number, crop: number | null, picture: ImageBitmap): Square {
  if (crop !== null) return cropOf(crop);
  let s = squares.get(id); if (s) return s;
  const c = canvas(480, 360); c.drawImage(picture, 0, 0, 480, 360); s = findSquare(c.getImageData(0, 0, 480, 360).data); squares.set(id, s); return s;
}
function cut(picture: ImageBitmap, [x, y, s]: Square, size: number): Uint8ClampedArray {
  const c = canvas(size, size); c.drawImage(picture, x, y, s, s, 0, 0, size, size);
  const px = c.getImageData(0, 0, size, size).data;
  if (s < size * 0.8) { sharpen(px, size, 0.55, Math.max(1, Math.round(size / s))); }
  return px;
}

async function cover(o: Extract<Order, { do: 'cover' }>, signal: AbortSignal): Promise<void> {
  const picture = await load(o.url, signal); if (!picture) { say({ is: 'nothing', what: 'cover', id: o.id, why: 'none' }); return; }
  const c = canvas(480, 360); c.drawImage(picture, 0, 0, 480, 360); const all = c.getImageData(0, 0, 480, 360).data;
  const s = o.crop === null ? findSquare(all) : cropOf(o.crop); squares.set(o.id, s);
  if (isBlank(all, 480, ...s)) { say({ is: 'nothing', what: 'cover', id: o.id, why: 'none' }); return; }
  const tones = o.tones ? tonesOf(all, 480, s) : null, px = withSmaller(cut(picture, s, o.size), o.size); picture.close();
  say({ is: 'cover', id: o.id, px, tones }, [px.buffer]);
}
async function large(o: Extract<Order, { do: 'large' }>, signal: AbortSignal): Promise<void> {
  let square: Square | null = o.crop === null ? squares.get(o.id) ?? null : cropOf(o.crop), picture: ImageBitmap | null = null, at: Square | null = null;
  if (square) for (const url of o.urls) { picture = await load(url, signal); at = picture && cropIn(square, picture.width, picture.height); if (at) break; picture?.close(); picture = null; }
  if (!picture || !at) { picture = await load(o.url, signal); if (!picture) { say({ is: 'nothing', what: 'large', id: o.id, why: 'none' }); return; } at = square = squareOf(o.id, o.crop, picture); }
  const px = withSmaller(cut(picture, at, o.size), o.size); picture.close(); say({ is: 'large', id: o.id, px, tones: null }, [px.buffer]);
}

onmessage = async ({ data: o }: MessageEvent<Order>) => {
  if (o.do === 'stop') { running.get(o.what + o.id)?.abort(); return; }
  if (o.do === 'wear') { const px = wear(o.size); say({ is: 'wear', px }, [px.buffer]); return; }
  if (o.do === 'drawn') { const px = withSmaller(cut(o.picture, [0, 0, o.picture.width], o.size), o.size); o.picture.close(); say({ is: o.as, id: o.id, px, tones: null }, [px.buffer]); return; }
  const stop = new AbortController(), key = o.do + o.id; running.set(key, stop);
  try { await (o.do === 'cover' ? cover(o, stop.signal) : large(o, stop.signal)); }
  catch { if (!stop.signal.aborted) say({ is: 'nothing', what: o.do, id: o.id, why: 'offline' }); }
  if (running.get(key) === stop) running.delete(key);
};
