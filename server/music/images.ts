/** GET /api/img: covers through our own server, kept on disk. Only Discogs' two image hosts, only pictures. */
import { createHash, randomBytes } from 'node:crypto';
import { mkdir, readdir, readFile, rename, rm, stat, unlink, writeFile } from 'node:fs/promises';
import { resolve } from 'node:path';
import { DATA_DIR } from '../lib/db';
import { HttpError } from '../lib/http';
import { upstreams, USER_AGENT } from './config';

const HOSTS = new Set(['i.discogs.com', 'img.discogs.com']);
const DIR = resolve(DATA_DIR, 'img');
export const MAX_BYTES = 12 * 1024 * 1024, MAX_DISK = 2 * 1024 ** 3;
// SVG is left out: opened on its own it could run scripts as this app.
const TYPES: Record<string, string> = { 'image/jpeg': 'jpg', 'image/png': 'png', 'image/webp': 'webp', 'image/gif': 'gif', 'image/avif': 'avif' };

export function allowedImage(raw: unknown): URL | null {
  if (typeof raw !== 'string' || raw.length > 4000) return null;
  try {
    const u = new URL(raw);
    return u.protocol === 'https:' && HOSTS.has(u.hostname) && !u.port && !u.username && !u.password && !/spacer\.gif/i.test(u.pathname) ? u : null;
  } catch { return null; }
}
/** Local address for a cover, or null when there is no real picture. */
export const imagePath = (raw: unknown): string | null => (allowedImage(raw) ? `/api/img?u=${encodeURIComponent(raw as string)}` : null);

export type Picture = { type: string; bytes: Buffer };
let downloads = 0;
const inFlight = new Map<string, Promise<Picture>>();
let active = 0;
const line: (() => void)[] = [];
/** At most 8 downloads at once. The image host is not part of the API's 60 a minute. */
async function slot<T>(fn: () => Promise<T>): Promise<T> {
  if (active >= 8) await new Promise<void>((r) => line.push(r)); else active++;
  try { return await fn(); } finally { const next = line.shift(); if (next) next(); else active--; }
}

export function getImage(raw: unknown): Promise<Picture> {
  const u = allowedImage(raw);
  if (!u) return Promise.reject(new HttpError(400, 'bad_request', 'Only Discogs cover images can be loaded here.'));
  const key = createHash('sha256').update(u.href).digest('hex');
  let p = inFlight.get(key);
  if (!p) { p = load(u, key).finally(() => inFlight.delete(key)); inFlight.set(key, p); }
  return p;
}
async function load(u: URL, key: string): Promise<Picture> {
  const base = resolve(DIR, key.slice(0, 2), key);
  for (const [type, ext] of Object.entries(TYPES)) {
    const bytes = await readFile(`${base}.${ext}`).catch(() => null);
    if (bytes?.length) return { type, bytes };
  }
  return slot(async () => {
    const pic = await download(u);
    if (++downloads % 300 === 0) void pruneImages();
    // A failed write (full disk, file in use) must not lose the picture we already have.
    try {
      await mkdir(resolve(DIR, key.slice(0, 2)), { recursive: true });
      const tmp = `${base}.${randomBytes(4).toString('hex')}.tmp`;
      await writeFile(tmp, pic.bytes);
      await rename(tmp, `${base}.${TYPES[pic.type]}`).catch(() => rm(tmp, { force: true }));
    } catch { /* keep going without the disk copy */ }
    return pic;
  });
}
async function download(start: URL): Promise<Picture> {
  let u = start;
  for (let hop = 0; hop < 3; hop++) {
    let r: Response;
    const fake = upstreams().images;
    try { r = await fetch(fake ? fake + u.pathname + u.search : u, { redirect: 'manual', headers: { 'User-Agent': USER_AGENT, Accept: 'image/avif,image/webp,image/jpeg,image/png,image/gif' }, signal: AbortSignal.timeout(20_000) }); }
    catch { throw new HttpError(503, 'offline', 'The cover could not be loaded because Discogs cannot be reached.'); }
    if (r.status >= 300 && r.status < 400) {
      const to = r.headers.get('location');
      void r.body?.cancel();
      const next = to && URL.canParse(to, u) ? allowedImage(new URL(to, u).href) : null;
      if (!next) throw new HttpError(502, 'upstream', 'The cover moved to an address that is not allowed.');
      u = next; continue;
    }
    const type = (r.headers.get('content-type') ?? '').split(';')[0].trim().toLowerCase();
    if (!r.ok || !(type in TYPES) || Number(r.headers.get('content-length') ?? 0) > MAX_BYTES) {
      void r.body?.cancel();
      throw r.status === 404 ? new HttpError(404, 'not_found', 'Discogs no longer has this cover.') : new HttpError(502, 'upstream', 'Discogs did not send a usable picture.');
    }
    const chunks: Uint8Array[] = []; let size = 0;
    try {
      for await (const c of r.body ?? []) { size += c.length; if (size > MAX_BYTES) throw new HttpError(502, 'upstream', 'This cover is too large.'); chunks.push(c); }
    } catch (e) { throw e instanceof HttpError ? e : new HttpError(503, 'offline', 'The cover stopped loading halfway.'); }
    if (!size) throw new HttpError(502, 'upstream', 'Discogs did not send a usable picture.');
    return { type, bytes: Buffer.concat(chunks) };
  }
  throw new HttpError(502, 'upstream', 'The cover keeps moving to another address.');
}

/** At the start and every 300 downloads: when the folder is over the limit, drop the oldest pictures. */
export async function pruneImages(max = MAX_DISK): Promise<void> {
  const files: { path: string; size: number; at: number }[] = [];
  for (const d of await readdir(DIR).catch(() => [])) for (const f of await readdir(resolve(DIR, d)).catch(() => [])) {
    const path = resolve(DIR, d, f), s = await stat(path).catch(() => null);
    if (s) files.push({ path, size: s.size, at: s.mtimeMs });
  }
  let total = files.reduce((a, f) => a + f.size, 0);
  if (total <= max) return;
  for (const f of files.sort((a, b) => a.at - b.at)) { if (total <= max * 0.8) break; await unlink(f.path).catch(() => {}); total -= f.size; }
}
