/**
 * What the services answered, kept in this browser so a repeat visit is instant.
 * Old answers stay past their age, so the site still works offline. They only go after half a year, or when there are too many.
 */
import type { RawCard } from './discogs';
import { done, tx } from './db';
import { ApiFailure } from './errors';
import type { Priority } from './queue';

const DAY = 86_400_000;
export const TTL = { search: 14 * DAY, release: 60 * DAY, musicbrainz: 60 * DAY, meta: 30 * DAY };
const MAX_ANSWERS = 2_500, MAX_AGE = 180 * DAY;

/** Travels with one action of mine: who is asking, whether they still care, and what it cost. */
export type Ctx = { priority: Priority; signal?: AbortSignal; /** requests that really went out */ network: number; /** something old was used because the service failed */ stale: boolean; /** when the oldest of it was saved */ staleAt?: number; fresh?: boolean };
export const newCtx = (priority: Priority, signal?: AbortSignal): Ctx => ({ priority, signal, network: 0, stale: false });

export type Kind = 'search' | 'release' | 'musicbrainz' | 'artist' | 'crate';
type Answer = { key: string; kind: Kind; scope: string; at: number; body: unknown };
const recent = new Map<string, Answer>(); // the last few, so flipping back costs nothing
const keep = (a: Answer): void => { recent.delete(a.key); recent.set(a.key, a); if (recent.size > 60) recent.delete(recent.keys().next().value!); };

async function find(key: string): Promise<Answer | null> {
  const hit = recent.get(key);
  if (hit) return hit;
  const a = await tx(['cache'], 'readonly', (at) => done<Answer | undefined>(at('cache').get(key))).catch(() => undefined); // without storage there is simply no copy
  if (a) keep(a);
  return a ?? null;
}
export async function peek<T>(key: string, ttl = Infinity): Promise<T | null> { const a = await find(key); return a && Date.now() - a.at <= ttl ? (a.body as T) : null; }
let puts = 0;
export function put(key: string, kind: Kind, scope: string | null, body: unknown): void {
  const a: Answer = { key, kind, scope: scope ?? '', at: Date.now(), body };
  keep(a);
  void tx(['cache'], 'readwrite', (at) => { at('cache').put(a); }).then(() => { if (++puts % 100 === 0) return prune(); }, () => prune(MAX_ANSWERS / 2)).catch(() => {});
}
/** Drops what is very old, then the oldest until at most `max` are left. */
export async function prune(max = MAX_ANSWERS): Promise<void> {
  await tx(['cache'], 'readwrite', async (at) => {
    const s = at('cache'), old = s.index('at');
    for (const k of await done(old.getAllKeys(IDBKeyRange.upperBound(Date.now() - MAX_AGE)))) s.delete(k);
    const over = (await done(s.count())) - max;
    if (over > 0) for (const k of await done(old.getAllKeys(null, over))) s.delete(k);
  });
}
/** One sentence for anything shown from an old copy, or null. */
export const staleNotice = (ctx: Ctx, service = 'Discogs'): string | null =>
  (ctx.stale ? `${service} did not answer, so this is a copy saved on ${new Date(ctx.staleAt ?? Date.now()).toLocaleDateString('en-GB', { day: 'numeric', month: 'long', year: 'numeric' })}.` : null);
export const byScope = <T>(kind: Kind, scope: string): Promise<T[]> =>
  tx(['cache'], 'readonly', (at) => done<Answer[]>(at('cache').index('scope').getAll([kind, scope], 200))).then((as) => as.sort((a, b) => b.at - a.at).map((a) => a.body as T), () => []);
export const isOutage = (e: unknown): e is ApiFailure => e instanceof ApiFailure && (e.code === 'offline' || e.code === 'upstream' || e.code === 'rate_limited');

/** Fresh copy if we have one, else the network, else an old copy (and `ctx.stale` says so). */
export async function cached<T>(key: string, kind: Kind, scope: string | null, ttl: number, ctx: Ctx, load: () => Promise<T>): Promise<T> {
  if (!ctx.fresh) { const hit = await peek<T>(key, ttl); if (hit !== null) return hit; }
  try {
    ctx.network++;
    const v = await load();
    put(key, kind, scope, v);
    return v;
  } catch (e) {
    ctx.network--;
    if (!isOutage(e) || ctx.fresh) throw e;
    const old = await find(key);
    if (old === null) throw e;
    ctx.stale = true; ctx.staleAt = Math.min(ctx.staleAt ?? Infinity, old.at);
    return old.body as T;
  }
}

// ---------- Small facts, always in memory so the map can ask for two hundred of them at once ----------
type Fact = { key: string; value: unknown; at: number };
const facts = new Map<string, Fact>();
let loading: Promise<void> | null = null;
/** Resolves when the facts from earlier visits are here. Every public call waits for it. */
export const ready = (): Promise<void> => (loading ??= tx(['facts'], 'readonly', (at) => done<Fact[]>(at('facts').getAll())).then((all) => { for (const f of all) if (!facts.has(f.key)) facts.set(f.key, f); }, () => {}));

let unsaved = new Set<string>(), timer: ReturnType<typeof setTimeout> | null = null;
function saveSoon(key: string): void {
  unsaved.add(key);
  timer ??= setTimeout(() => {
    const keys = unsaved; unsaved = new Set(); timer = null;
    void tx(['facts'], 'readwrite', (at) => { for (const k of keys) { const f = facts.get(k); if (f) at('facts').put(f); else at('facts').delete(k); } }).catch(() => {});
  }, 250);
}
const setFact = (key: string, value: unknown): void => { facts.set(key, { key, value, at: Date.now() }); saveSoon(key); };
const drop = (prefix: string): void => { for (const k of [...facts.keys()]) if (k.startsWith(prefix)) { facts.delete(k); saveSoon(k); } };

/** How many records a search has. */
export type Total = { total: number; /** false when near-miss records were counted too */ exact: boolean; /** every single record was seen, so no doubt is left */ whole: boolean };
export function peekTotal(family: string, ttl = TTL.search): Total | null { const f = facts.get(`total:${family}`); return f && Date.now() - f.at <= ttl ? (f.value as Total) : null; }
export const saveTotal = (family: string, t: Total): void => setFact(`total:${family}`, t);
export const forgetTotals = (): void => drop('total:');

/** Countries with so few records that all of them fit on one page: every filter is then answered here. */
export function peekSmall(name: string, ttl = TTL.search): RawCard[] | null { const f = facts.get(`small:${name}`); return f && Date.now() - f.at <= ttl ? (f.value as RawCard[]) : null; }
export const saveSmall = (name: string, cards: RawCard[]): void => setFact(`small:${name}`, cards);

/** Things learned about the services. "It works" is remembered for a month, "it does not" is asked again the next day. */
export function meta(key: string): boolean | null { const f = facts.get(`meta:${key}`); return f && Date.now() - f.at <= (f.value === true ? TTL.meta : DAY) ? f.value === true : null; }
export const saveMeta = (key: string, v: boolean): void => setFact(`meta:${key}`, v);

// ---------- Requests of the last minute, shared by every open tab ----------
const SENT = 'world-crate.sent';
export function recentSends(now = Date.now()): number[] {
  try {
    const v = JSON.parse(localStorage.getItem(SENT) ?? '[]') as unknown;
    // A time in the future means the clock was set back: count it as just now, which costs a minute at most.
    return Array.isArray(v) ? v.filter((t): t is number => typeof t === 'number' && Number.isFinite(t)).slice(-60).map((t) => Math.max(0, now - t)).filter((a) => a < 60_000) : [];
  } catch { return []; }
}
export function rememberSend(): void {
  const now = Date.now();
  try { localStorage.setItem(SENT, JSON.stringify([...recentSends(now).map((a) => now - a), now])); } catch { /* then a reload starts counting again */ }
}
/** Another tab sent something. */
export const onOtherSends = (tell: () => void): void => { if (typeof window !== 'undefined') window.addEventListener('storage', (e) => { if (e.key === SENT) tell(); }); };

/** For tests. */
export async function forgetEverything(): Promise<void> {
  recent.clear(); facts.clear(); unsaved.clear(); loading = null;
  try { localStorage.removeItem(SENT); } catch { /* none here */ }
  await tx(['cache', 'facts'], 'readwrite', (at) => { at('cache').clear(); at('facts').clear(); });
}
export async function ageEverything(ms: number): Promise<void> {
  for (const f of facts.values()) f.at -= ms;
  for (const a of recent.values()) a.at -= ms;
  await tx(['cache'], 'readwrite', async (at) => { for (const a of await done<Answer[]>(at('cache').getAll())) at('cache').put({ ...a, at: a.at - ms }); });
  recent.clear();
}
