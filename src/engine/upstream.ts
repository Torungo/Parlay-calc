/**
 * The only place that talks to Discogs and MusicBrainz. Everything goes through the two queues.
 *
 * The browser asks them directly. The token travels as a query parameter, which Discogs documents and which needs no extra
 * "may I" request per call (those would count against the 60 a minute). When Discogs refuses, for a bad token or too many
 * requests, it leaves out the header that lets a page read the answer. So a refusal looks like a dead line, and `refusal()` tells the two apart.
 */
import type { Status } from '@shared/types';
import { type Ctx, newCtx, onOtherSends, recentSends, rememberSend } from './cache';
import { hasToken, hasWorked, limits, rememberWorks, setToken, theToken, tidyToken, upstreams } from './config';
import { ApiFailure } from './errors';
import { INTERACTIVE, RateQueue, Retry } from './queue';

/** A tab I am not looking at stays a little below the limit, so it never races the one I use for the last free places. */
const hidden = () => typeof document !== 'undefined' && document.hidden;
export const discogsQueue = new RateQueue({ get limit() { return limits.perMinute - (hidden() ? 8 : 0); }, windowMs: 60_000, backgroundReserve: 28, concurrency: 6, onSend: rememberSend, recent: () => recentSends() }); // 28 free = about six digs, even while the map fills in
discogsQueue.restore(recentSends());
onOtherSends(() => discogsQueue.restore(recentSends()));
export const mbQueue = new RateQueue({ limit: 1, get windowMs() { return limits.musicbrainzGapMs; }, margin: 0, concurrency: 1, backoffMs: 2_000, maxBackoffMs: 20_000 });

type Health = { ok: boolean | null; error: string | null };
const discogsHealth: Health = { ok: null, error: null }, mbHealth: Health = { ok: null, error: null };
let tokenValid: boolean | null = null;
/** Refusals in a row since the last real answer. */
let refusals = 0;

const NO_TOKEN = 'Discogs needs a free token before it answers.';
const BAD_TOKEN = 'Discogs did not accept the token. Make a new one at discogs.com/settings/developers and paste it here.';
export function requireToken(): void {
  if (!hasToken()) throw new ApiFailure('no_token', NO_TOKEN);
  if (tokenValid === false) throw new ApiFailure('bad_token', BAD_TOKEN);
}

const query = (params: Record<string, string>) => new URLSearchParams(Object.entries(params).sort(([a], [b]) => (a < b ? -1 : 1))).toString();
const problem = (h: Health, e: ApiFailure): ApiFailure => { h.ok = false; h.error = e.message; return e; };
const offline = (h: Health, name: string) => new Retry(problem(h, new ApiFailure('offline', `${name} cannot be reached. Check your internet connection.`)), { afterMs: 1_200, maxAttempts: 2 });

type Heard = { status: number; body: string } | 'unreadable' | 'slow';
/** The error itself is dropped on purpose: it can quote the address, and the token is in there. */
async function ask(url: string): Promise<Heard> {
  try {
    const r = await fetch(url, { headers: { Accept: 'application/json' }, credentials: 'omit', referrerPolicy: 'no-referrer', cache: 'no-store', signal: AbortSignal.timeout(20_000) });
    return { status: r.status, body: await r.text() };
  } catch (e) { return (e as Error | null)?.name === 'TimeoutError' ? 'slow' : 'unreadable'; }
}
function json(body: string): unknown { try { return JSON.parse(body) as unknown; } catch { return undefined; } }

/** Discogs gave an answer the page may not read. Without a token it always says "authenticate first" readably, so that shows whether the line is up. */
async function refusal(): Promise<Error> {
  if (typeof (await ask(`${upstreams.discogs}/`)) === 'string') return offline(discogsHealth, 'Discogs');
  refusals++;
  // A token that never worked is wrong. One that did is only asked to wait, unless a full minute of silence changed nothing.
  if (!hasWorked() || refusals > 2) { tokenValid = false; rememberWorks(false); return problem(discogsHealth, new ApiFailure('bad_token', BAD_TOKEN)); }
  return tooFast();
}
const tooFast = () => new Retry(problem(discogsHealth, new ApiFailure('rate_limited', 'Discogs asked us to slow down. Try again in a minute.')), { afterMs: limits.perMinute > 60 ? 50 : 61_000, pauseAll: true, maxAttempts: 3 });

export function discogs(path: string, params: Record<string, string>, ctx: Ctx): Promise<unknown> {
  try { requireToken(); } catch (e) { return Promise.reject(e); }
  const qs = query(params), key = qs ? `${path}?${qs}` : path;
  return discogsQueue.add(key, async () => {
    requireToken(); // may have changed while waiting in line
    const got = await ask(`${upstreams.discogs}${key}${qs ? '&' : '?'}token=${encodeURIComponent(theToken()!)}`);
    if (got === 'unreadable') throw await refusal();
    if (got === 'slow') throw new Retry(problem(discogsHealth, new ApiFailure('upstream', 'Discogs is taking too long. Try again in a moment.')), { afterMs: 1_500, maxAttempts: 2 });
    if (got.status === 401) { tokenValid = false; rememberWorks(false); throw problem(discogsHealth, new ApiFailure('bad_token', BAD_TOKEN)); }
    if (got.status === 429) throw tooFast();
    refusals = 0;
    if (!hasWorked()) rememberWorks(true);
    tokenValid = true;
    if (got.status === 404) throw new ApiFailure('not_found', 'Discogs does not have that.');
    const ok = got.status >= 200 && got.status < 300, j = ok ? json(got.body) : undefined;
    if (j === undefined || j === null) {
      const err = problem(discogsHealth, new ApiFailure('upstream', `Discogs is having trouble (${got.status}). Try again in a moment.`));
      if (got.status >= 500 || ok) throw new Retry(err, { afterMs: 1_500, maxAttempts: 3 });
      throw err;
    }
    discogsHealth.ok = true; discogsHealth.error = null;
    return j;
  }, { priority: ctx.priority, signal: ctx.signal });
}

export function musicbrainz(path: string, params: Record<string, string>, ctx: Ctx): Promise<unknown> {
  const key = `${path}?${query({ ...params, fmt: 'json' })}`;
  return mbQueue.add(key, async () => {
    const got = await ask(`${upstreams.musicbrainz}${key}`);
    if (got === 'unreadable' && typeof navigator !== 'undefined' && navigator.onLine === false) throw offline(mbHealth, 'MusicBrainz');
    if (typeof got === 'object' && got.status === 404) throw new ApiFailure('not_found', 'MusicBrainz does not have that.');
    const status = typeof got === 'object' ? got.status : 503, ok = status >= 200 && status < 300, j = ok ? json((got as { body: string }).body) : undefined; // a 504 comes with an HTML page
    if (j === undefined || j === null) {
      const err = problem(mbHealth, new ApiFailure('upstream', 'MusicBrainz is busy right now. Try again in a moment.'));
      if (status === 429 || status >= 500 || ok) throw new Retry(err, { pauseAll: true, maxAttempts: 4 });
      throw err;
    }
    mbHealth.ok = true; mbHealth.error = null;
    return j;
  }, { priority: ctx.priority, signal: ctx.signal });
}

export const status = (): Status => ({
  token: hasToken(), tokenValid: hasToken() ? tokenValid : null,
  discogs: { ok: discogsHealth.ok, left: discogsQueue.left, queued: discogsQueue.queued, error: hasToken() ? discogsHealth.error : NO_TOKEN },
  musicbrainz: { ok: mbHealth.ok, queued: mbQueue.queued, error: mbHealth.error },
});
const fresh = () => { tokenValid = null; refusals = 0; discogsHealth.ok = null; discogsHealth.error = null; };
/** Keeps the token in this browser if Discogs accepts it. */
export async function connect(pasted: string): Promise<Status> {
  const t = tidyToken(pasted), before = theToken(), worked = hasWorked();
  if (!t) throw new ApiFailure('bad_request', 'That does not look like a Discogs token. It is one long word of 40 letters.');
  setToken(t); fresh();
  // The smallest search there is: if this works, so does everything else here.
  try { await discogs('/database/search', { country: 'Panama', type: 'release', per_page: '1' }, newCtx(INTERACTIVE)); } catch (e) {
    if (e instanceof ApiFailure && e.code === 'bad_token') { setToken(before); rememberWorks(worked); fresh(); }
    throw e;
  }
  return status();
}
export function disconnect(): Status { setToken(null); fresh(); return status(); }
