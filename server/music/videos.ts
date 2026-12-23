/** YouTube links I pasted. They belong to one track of one release and survive everything except being removed. */
import type { Video } from '../../shared/types';
import { db } from '../lib/db';
import { HttpError } from '../lib/http';
import './cache'; // creates the table
import { upstreams, USER_AGENT } from './config';
import type { Pasted } from './discogs';
import { parseYouTubeId } from './youtube';

export function pastedFor(releaseId: number): Pasted {
  return db.prepare('SELECT track_key, youtube_id, title, seconds FROM videos WHERE release_id = ?').all(releaseId)
    .map((r) => ({ trackKey: String(r.track_key), video: { youtubeId: String(r.youtube_id), title: String(r.title ?? ''), seconds: r.seconds === null ? null : Number(r.seconds) } }));
}
async function titleOf(id: string): Promise<string> {
  try {
    const watch = encodeURIComponent(`https://www.youtube.com/watch?v=${id}`);
    const r = await fetch(`${upstreams().youtube}/oembed?format=json&url=${watch}`, { headers: { 'User-Agent': USER_AGENT }, signal: AbortSignal.timeout(4_000) });
    const j = r.ok ? ((await r.json()) as { title?: unknown }) : null;
    if (typeof j?.title === 'string' && j.title.trim()) return j.title.trim().slice(0, 300);
  } catch { /* YouTube is out of reach: the link still works later */ }
  return 'Pasted link';
}
const check = (releaseId: number, trackKey: string) => {
  if (!Number.isSafeInteger(releaseId) || releaseId <= 0 || !/^(\*|\d{1,4})$/.test(trackKey)) throw new HttpError(400, 'bad_request', 'That record or track is not valid.');
};
export async function setVideo(releaseId: number, trackKey: string, url: unknown): Promise<Video> {
  check(releaseId, trackKey);
  const youtubeId = typeof url === 'string' ? parseYouTubeId(url) : null;
  if (!youtubeId) throw new HttpError(400, 'bad_request', 'That is not a link to a YouTube video.');
  const title = await titleOf(youtubeId);
  db.prepare(`INSERT INTO videos (release_id, track_key, youtube_id, title, seconds, updated_at) VALUES (?, ?, ?, ?, NULL, ?)
    ON CONFLICT(release_id, track_key) DO UPDATE SET youtube_id = excluded.youtube_id, title = excluded.title, seconds = NULL, updated_at = excluded.updated_at`).run(releaseId, trackKey, youtubeId, title, new Date().toISOString());
  return { youtubeId, title, seconds: null };
}
export function clearVideo(releaseId: number, trackKey: string): void {
  check(releaseId, trackKey);
  db.prepare('DELETE FROM videos WHERE release_id = ? AND track_key = ?').run(releaseId, trackKey);
}
