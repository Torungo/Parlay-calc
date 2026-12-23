import { type Request, type RequestHandler, type Response, Router } from 'express';
import { byId, type Country } from '../../shared/countries';
import { DECADES, type Filters, GENRES } from '../../shared/types';
import { HttpError } from '../lib/http';
import { anywhere, randomRecord } from './anywhere';
import { digArtists, digProgress } from './artists';
import { cached, newCtx, staleNotice, TTL } from './cache';
import { counts, lookingAt } from './counts';
import { digReleased } from './dig';
import { parseRelease } from './discogs';
import { getImage, pruneImages } from './images';
import { INTERACTIVE, isAbort } from './queue';
import { discogs, recheck, requireToken, status } from './upstream';
import { clearVideo, pastedFor, setVideo } from './videos';

// ---------- Reading requests ----------
const bad = (m: string) => new HttpError(400, 'bad_request', m);
const one = (q: Request, k: string): string | null => { const v = q.query[k]; if (v === undefined || v === '') return null; if (typeof v !== 'string') throw bad(`Give ${k} once.`); return v; };
const whole = (s: string, name: string, min: number, max: number): number => { const n = /^-?\d{1,16}$/.test(s) ? Number(s) : NaN; if (!(n >= min && n <= max)) throw bad(`${name} is not valid.`); return n; };
export function readFilters(q: Request): Filters {
  const genre = one(q, 'genre'), style = one(q, 'style'), decade = one(q, 'decade'), mode = one(q, 'mode') ?? 'released', rarity = one(q, 'rarity');
  if (genre && !(GENRES as readonly string[]).includes(genre)) throw bad('Discogs has no such genre.');
  if (style && style.length > 80) throw bad('That style is not valid.');
  if (decade && !(DECADES as readonly number[]).includes(Number(decade))) throw bad('That decade is not valid.');
  if (mode !== 'released' && mode !== 'artists') throw bad('That mode is not valid.');
  const r = rarity === null ? 50 : Number(rarity);
  if (!Number.isFinite(r)) throw bad('That rarity is not valid.');
  return { genre, style, decade: decade ? Number(decade) : null, mode, rarity: Math.round(Math.min(100, Math.max(0, r))) };
}
function readCountry(id: string | null): Country { const c = id && Object.hasOwn(byId, id) ? byId[id] : null; if (!c) throw bad('That country is not on the map.'); return c; }

/** Runs a handler with a signal that fires when the browser stops waiting, so queued requests are dropped. */
const handle = (fn: (q: Request, r: Response, signal: AbortSignal) => Promise<unknown> | unknown): RequestHandler => async (q, r, next) => {
  const gone = new AbortController();
  r.on('close', () => { if (!r.writableEnded) gone.abort(); });
  try {
    const v = await fn(q, r, gone.signal);
    if (r.headersSent || gone.signal.aborted) return;
    r.setHeader('Cache-Control', 'no-store');
    if (v === undefined) r.status(204).end(); else r.json(v);
  } catch (e) {
    if (gone.signal.aborted && isAbort(e)) return;
    next(e);
  }
};

export const musicRouter = Router();
void pruneImages();

musicRouter.get('/status', handle(() => status()));
musicRouter.post('/status/recheck', handle((_q, _r, signal) => recheck(signal)));

musicRouter.get('/dig', handle((q, _r, signal) => {
  requireToken();
  const c = readCountry(one(q, 'country')), f = readFilters(q), seed = whole(one(q, 'seed') ?? '0', 'The seed', -Number.MAX_SAFE_INTEGER, Number.MAX_SAFE_INTEGER);
  lookingAt(c);
  return f.mode === 'artists' ? digArtists(c, f, seed, signal) : digReleased(c, f, seed, newCtx(INTERACTIVE, signal));
}));
musicRouter.get('/dig/:digId', handle((q) => { requireToken(); return digProgress(String(q.params.digId)); }));
musicRouter.get('/random', handle((q, _r, signal) => {
  requireToken();
  const id = one(q, 'country');
  return randomRecord(id ? readCountry(id) : null, readFilters(q), newCtx(INTERACTIVE, signal));
}));
musicRouter.get('/anywhere', handle((_q, _r, signal) => { requireToken(); return anywhere(newCtx(INTERACTIVE, signal)); }));
musicRouter.get('/counts', handle((q) => counts(readFilters(q))));

musicRouter.get('/release/:id', handle(async (q, _r, signal) => {
  requireToken();
  const id = whole(String(q.params.id), 'That record', 1, Number.MAX_SAFE_INTEGER), ctx = newCtx(INTERACTIVE, signal);
  let raw: unknown;
  try { raw = await cached<unknown>(`release:1:${id}`, 'release', null, TTL.release, ctx, () => discogs(`/releases/${id}`, {}, ctx)); }
  catch (e) { if (e instanceof HttpError && e.code === 'not_found') throw new HttpError(404, 'not_found', 'Discogs no longer has this record.'); throw e; }
  const d = parseRelease(raw, pastedFor(id), staleNotice(ctx));
  if (!d) throw new HttpError(502, 'upstream', 'Discogs sent an answer we could not read.');
  return d;
}));

musicRouter.put('/videos/:releaseId/:trackKey', handle((q) => setVideo(whole(String(q.params.releaseId), 'That record', 1, Number.MAX_SAFE_INTEGER), String(q.params.trackKey), (q.body as { url?: unknown } | undefined)?.url)));
musicRouter.delete('/videos/:releaseId/:trackKey', handle((q) => clearVideo(whole(String(q.params.releaseId), 'That record', 1, Number.MAX_SAFE_INTEGER), String(q.params.trackKey))));

musicRouter.get('/img', handle(async (q, r) => {
  const pic = await getImage(q.query.u);
  if (r.destroyed) return;
  r.setHeader('Content-Type', pic.type);
  r.setHeader('Cache-Control', 'public, max-age=31536000, immutable');
  r.setHeader('Content-Security-Policy', "default-src 'none'; sandbox");
  r.setHeader('Cross-Origin-Resource-Policy', 'same-origin');
  r.end(pic.bytes);
}));
