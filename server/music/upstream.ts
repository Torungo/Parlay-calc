/** The only place that talks to Discogs and MusicBrainz. Everything goes through the two queues. */
import type { Status } from '../../shared/types';
import { HttpError } from '../lib/http';
import { authHeader, hasToken, limits, reloadToken, upstreams, USER_AGENT } from './config';
import { type Ctx, recentSends, rememberSend } from './cache';
import { INTERACTIVE, RateQueue, Retry } from './queue';

export const discogsQueue = new RateQueue({ limit: limits().perMinute, windowMs: 60_000, backgroundReserve: 28, concurrency: 6, onSend: rememberSend }); // 28 free = about six digs, even while the map fills in
discogsQueue.restore(recentSends());
export const mbQueue = new RateQueue({ limit: 1, windowMs: limits().musicbrainzGapMs, margin: 0, concurrency: 1, backoffMs: 2_000, maxBackoffMs: 20_000 });

type Health = { ok: boolean | null; error: string | null };
const discogsHealth: Health = { ok: null, error: null }, mbHealth: Health = { ok: null, error: null };
let tokenValid: boolean | null = null;

const NO_TOKEN = 'Discogs needs a free token. Paste it into the .env file next to the app, then check again.';
const BAD_TOKEN = 'Discogs did not accept the token in your .env file. Make a new one at discogs.com/settings/developers, paste it in, then check again.';
export function requireToken(): void {
  if (!hasToken()) throw new HttpError(401, 'no_token', NO_TOKEN);
  if (tokenValid === false || !authHeader()) { tokenValid = false; throw new HttpError(401, 'bad_token', BAD_TOKEN); }
}

const num = (v: string | null): number | null => (v !== null && /^\d+(\.\d+)?$/.test(v.trim()) ? Number(v) : null);
const retryAfter = (r: Response): number | null => { const s = num(r.headers.get('retry-after')); return s === null ? null : Math.min(120, Math.max(1, s)) * 1000; };
const query = (params: Record<string, string>) => new URLSearchParams(Object.entries(params).sort(([a], [b]) => (a < b ? -1 : 1))).toString();
const problem = (h: Health, e: HttpError): HttpError => { h.ok = false; h.error = e.message; return e; };

async function get(url: string, headers: Record<string, string>, h: Health, name: string): Promise<{ r: Response; body: string }> {
  try {
    const r = await fetch(url, { headers: { 'User-Agent': USER_AGENT, Accept: 'application/json', ...headers }, signal: AbortSignal.timeout(20_000) });
    return { r, body: await r.text() };
  } catch {
    // The original error is dropped on purpose: it can quote headers.
    throw new Retry(problem(h, new HttpError(503, 'offline', `${name} cannot be reached. Check your internet connection.`)), { afterMs: 1_200, maxAttempts: 2 });
  }
}
function json(body: string): unknown { try { return JSON.parse(body) as unknown; } catch { return undefined; } }

export function discogs(path: string, params: Record<string, string>, ctx: Ctx): Promise<unknown> {
  try { requireToken(); } catch (e) { return Promise.reject(e); }
  const qs = query(params);
  const key = qs ? `${path}?${qs}` : path;
  return discogsQueue.add(key, async () => {
    requireToken(); // may have changed while waiting in line
    const { r, body } = await get(`${upstreams().discogs}${key}`, { Authorization: authHeader()! }, discogsHealth, 'Discogs');
    discogsQueue.observe(num(r.headers.get('x-discogs-ratelimit')), num(r.headers.get('x-discogs-ratelimit-remaining')));
    if (r.status === 401) { tokenValid = false; throw problem(discogsHealth, new HttpError(401, 'bad_token', BAD_TOKEN)); }
    if (r.status === 429) throw new Retry(problem(discogsHealth, new HttpError(429, 'rate_limited', 'Discogs asked us to slow down. Try again in a minute.')), { afterMs: retryAfter(r), pauseAll: true, maxAttempts: 5 });
    if (r.status === 404) { tokenValid = true; throw new HttpError(404, 'not_found', 'Discogs does not have that.'); }
    const j = r.ok ? json(body) : undefined;
    if (j === undefined || j === null) {
      const err = problem(discogsHealth, new HttpError(502, 'upstream', `Discogs is having trouble (${r.status}). Try again in a moment.`));
      if (r.status >= 500 || r.ok) throw new Retry(err, { afterMs: retryAfter(r) ?? 1_500, maxAttempts: 3 });
      throw err;
    }
    tokenValid = true; discogsHealth.ok = true; discogsHealth.error = null;
    return j;
  }, { priority: ctx.priority, signal: ctx.signal });
}

export function musicbrainz(path: string, params: Record<string, string>, ctx: Ctx): Promise<unknown> {
  const key = `${path}?${query({ ...params, fmt: 'json' })}`;
  return mbQueue.add(key, async () => {
    const { r, body } = await get(`${upstreams().musicbrainz}${key}`, {}, mbHealth, 'MusicBrainz');
    if (r.status === 404) throw new HttpError(404, 'not_found', 'MusicBrainz does not have that.');
    const j = r.ok ? json(body) : undefined; // a 504 comes with an HTML page
    if (j === undefined || j === null) {
      const err = problem(mbHealth, new HttpError(502, 'upstream', 'MusicBrainz is busy right now. Try again in a moment.'));
      if (r.status === 429 || r.status >= 500 || r.ok) throw new Retry(err, { afterMs: retryAfter(r), pauseAll: true, maxAttempts: 4 });
      throw err;
    }
    mbHealth.ok = true; mbHealth.error = null;
    return j;
  }, { priority: ctx.priority, signal: ctx.signal });
}

export const status = (): Status => ({
  token: hasToken(),
  tokenValid: hasToken() ? tokenValid : null,
  discogs: { ok: discogsHealth.ok, limit: discogsQueue.publishedLimit, remaining: discogsQueue.remaining, queued: discogsQueue.queued, error: hasToken() ? discogsHealth.error : NO_TOKEN },
  musicbrainz: { ok: mbHealth.ok, queued: mbQueue.queued, error: mbHealth.error },
});
/** Read .env again and ask Discogs who the token belongs to. The answer itself is thrown away. */
export async function recheck(signal?: AbortSignal): Promise<Status> {
  reloadToken();
  tokenValid = null; discogsHealth.ok = null; discogsHealth.error = null;
  if (hasToken()) await discogs('/oauth/identity', {}, { priority: INTERACTIVE, signal, network: 0, stale: false }).catch((e: unknown) => { if ((e as Error).name === 'AbortError') throw e; });
  return status();
}
