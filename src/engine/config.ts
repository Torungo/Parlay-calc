/** My Discogs token. It is typed in once per browser, kept in that browser only, and sent to api.discogs.com only. */
const KEY = 'world-crate.token', WORKS = 'world-crate.token-works';

export type Upstreams = { discogs: string; musicbrainz: string; youtube: string };
export const upstreams: Upstreams = { discogs: 'https://api.discogs.com', musicbrainz: 'https://musicbrainz.org', youtube: 'https://www.youtube.com' };
/** Requests a minute, and the pause between two questions to MusicBrainz. Tests make both faster. */
export const limits = { perMinute: 60, musicbrainzGapMs: 1100 };

const read = (k: string): string | null => { try { return localStorage.getItem(k); } catch { return null; } };
const write = (k: string, v: string | null): void => { try { if (v === null) localStorage.removeItem(k); else localStorage.setItem(k, v); } catch { /* then it lasts as long as this page */ } };

/** What I paste may come with quotes, spaces or "DISCOGS_TOKEN=" around it. Null when no token can be in there. */
export function tidyToken(pasted: string): string | null {
  const t = pasted.trim().replace(/^.*?token\s*[=:]\s*/i, '').replace(/^["']+|["';,.]+$/g, '').trim();
  return /^[A-Za-z0-9_-]{16,100}$/.test(t) ? t : null;
}
let token = read(KEY);
export const hasToken = (): boolean => token !== null;
export const theToken = (): string | null => token;
export function setToken(t: string | null): void { token = t; write(KEY, t); write(WORKS, null); }

/** Whether this token has ever been accepted. It decides how a refusal is read: too fast, or not allowed at all. */
export const hasWorked = (): boolean => read(WORKS) === '1';
export const rememberWorks = (yes: boolean): void => write(WORKS, yes ? '1' : null);
