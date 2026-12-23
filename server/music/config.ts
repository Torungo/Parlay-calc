/** Token and upstream addresses. The token lives only in this module and in the Authorization header. */
import { existsSync, readFileSync } from 'node:fs';
import { fileURLToPath } from 'node:url';

type Env = Record<string, string | undefined>;
const ROOT_ENV = fileURLToPath(new URL('../../.env', import.meta.url));

export type Upstreams = { discogs: string; musicbrainz: string; images: string | null; youtube: string };
const REAL: Upstreams = { discogs: 'https://api.discogs.com', musicbrainz: 'https://musicbrainz.org', images: null, youtube: 'https://www.youtube.com' };

/** Addresses can be redirected to the fake upstream only while NODE_ENV=test. Anywhere else the overrides are ignored. */
export function upstreams(env: Env = process.env): Upstreams {
  if (env.NODE_ENV !== 'test') return REAL;
  return {
    discogs: env.WORLD_CRATE_DISCOGS_URL ?? REAL.discogs,
    musicbrainz: env.WORLD_CRATE_MUSICBRAINZ_URL ?? REAL.musicbrainz,
    images: env.WORLD_CRATE_IMAGES_URL ?? null, // null = fetch the i.discogs.com address itself
    youtube: env.WORLD_CRATE_YOUTUBE_URL ?? REAL.youtube,
  };
}
/** Requests per minute and MusicBrainz spacing. Only tests may change them. */
export function limits(env: Env = process.env): { perMinute: number; musicbrainzGapMs: number } {
  const t = env.NODE_ENV === 'test';
  return { perMinute: (t && Number(env.WORLD_CRATE_TEST_RATE)) || 60, musicbrainzGapMs: (t && Number(env.WORLD_CRATE_TEST_MB_GAP)) || 1100 };
}

/** Notepad may save a BOM or UTF-16, and Windows may hide that the file is really ".env.txt". Accept all of it. */
export function parseEnvToken(bytes: Buffer): string | null {
  const text = bytes[0] === 0xff && bytes[1] === 0xfe ? bytes.toString('utf16le') : bytes.toString('utf8');
  for (const line of text.replace(/^\uFEFF/, '').split(/\r?\n/)) {
    const m = /^\s*(?:export\s+)?DISCOGS_TOKEN\s*=\s*(.*)$/.exec(line);
    if (!m) continue;
    const v = m[1].trim().replace(/^(["'])(.*)\1$/, '$2').trim();
    if (v) return v;
  }
  return null;
}
function readToken(): string | null {
  // In tests the user's real .env is never touched.
  const file = process.env.NODE_ENV === 'test' ? process.env.WORLD_CRATE_ENV_FILE : [ROOT_ENV, `${ROOT_ENV}.txt`].find((f) => existsSync(f));
  if (file && existsSync(file)) {
    try { const t = parseEnvToken(readFileSync(file)); if (t) return t; } catch { /* unreadable file: fall through to the environment */ }
  }
  return process.env.DISCOGS_TOKEN?.trim() || null;
}

let token = readToken();
export const reloadToken = (): void => { token = readToken(); };
export const hasToken = (): boolean => token !== null;
/** Null when missing or impossible in a header (fetch would otherwise quote the bad value in its error text). */
export const authHeader = (): string | null => (token && /^[\x21-\x7e]+$/.test(token) ? `Discogs token=${token}` : null);

export const USER_AGENT = 'WorldCrate/1.0 (personal crate digging app, runs locally)';
