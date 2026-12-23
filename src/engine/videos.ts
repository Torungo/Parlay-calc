/** YouTube links I pasted. They belong to one track of one release and survive everything except being removed. */
import type { Video } from '@shared/types';
import { upstreams } from './config';
import { change, look } from './crates/shelf';
import type { Pasted } from './discogs';
import { ApiFailure } from './errors';
import { parseYouTubeId } from './youtube';

export const pastedFor = (releaseId: number): Promise<Pasted> => look((s) => [...s.videos.values()].filter((v) => v.releaseId === releaseId).map(({ trackKey, video }) => ({ trackKey, video })));
async function titleOf(id: string): Promise<string> {
  try {
    const r = await fetch(`${upstreams.youtube}/oembed?format=json&url=${encodeURIComponent(`https://www.youtube.com/watch?v=${id}`)}`, { credentials: 'omit', signal: AbortSignal.timeout(4_000) });
    const j = r.ok ? ((await r.json()) as { title?: unknown }) : null;
    if (typeof j?.title === 'string' && j.title.trim()) return j.title.trim().slice(0, 300);
  } catch { /* YouTube is out of reach: the link still works later */ }
  return 'Pasted link';
}
const check = (releaseId: number, trackKey: string) => {
  if (!Number.isSafeInteger(releaseId) || releaseId <= 0 || !/^(\*|\d{1,4})$/.test(trackKey)) throw new ApiFailure('bad_request', 'That record or track is not valid.');
};
export async function setVideo(releaseId: number, trackKey: string, url: unknown): Promise<Video> {
  check(releaseId, trackKey);
  const youtubeId = typeof url === 'string' ? parseYouTubeId(url) : null;
  if (!youtubeId) throw new ApiFailure('bad_request', 'That is not a link to a YouTube video.');
  const video: Video = { youtubeId, title: await titleOf(youtubeId), seconds: null }, key = `${releaseId}:${trackKey}`;
  await change((s) => s.put('videos', key, { key, releaseId, trackKey, video, updatedAt: new Date().toISOString() }));
  return video;
}
export async function clearVideo(releaseId: number, trackKey: string): Promise<void> {
  check(releaseId, trackKey);
  await change((s) => s.drop('videos', `${releaseId}:${trackKey}`));
}
