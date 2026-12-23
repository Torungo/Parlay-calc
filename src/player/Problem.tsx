import { useEffect, useState, type FormEvent } from 'react';
import { api } from '@/engine/api';
import { youtubeSearch } from '@/lib/format';
import { usePlayer, type PlayItem } from '@/state/player';
import { tellPasted } from '@/state/videos';
import { toast } from '@/state/toasts';
import { Button, Icon } from '@/ui';
import { blockedReason } from './youtube';

const WAIT = 8;

/** Sits next to the video, never on top of it: why it does not play, and what I can do about it. */
export function Problem({ item, code, offline, hasNext, onRetry }: { item: PlayItem; code: number | null; offline: boolean; hasNext: boolean; onRetry: () => void }) {
  const [url, setUrl] = useState('');
  const [error, setError] = useState<string | null>(null);
  const [busy, setBusy] = useState(false);
  const [left, setLeft] = useState(WAIT);
  const [stay, setStay] = useState(false);
  const skipping = !offline && hasNext && !stay;

  useEffect(() => {
    if (!skipping) return;
    if (left <= 0) { usePlayer.getState().next(); return; }
    const t = setTimeout(() => setLeft(left - 1), 1000);
    return () => clearTimeout(t);
  }, [skipping, left]);

  const attach = async (e: FormEvent) => {
    e.preventDefault();
    if (!url.trim() || busy) return;
    setBusy(true); setError(null);
    try {
      const video = await api.setVideo(item.release.id, item.track?.key ?? '*', url.trim());
      tellPasted(item.release.id, item.track?.key ?? '*', video);
      const p = usePlayer.getState();
      if (p.item !== item) return; // I moved on while it was saving
      const fixed = { ...item, video };
      p.play(fixed, { queue: p.queue.map((q) => (q === item || (q.release.id === item.release.id && q.track?.key === item.track?.key) ? fixed : q)) });
      toast(item.track ? 'Link saved for this track' : 'Link saved for this record');
    } catch (x) { setError((x as Error).message); setBusy(false); }
  };

  if (offline) {
    return (
      <div className="play-problem" role="status">
        <p><strong>YouTube could not be reached.</strong> Check your connection, or an ad blocker that stops youtube.com.</p>
        <div><Button kind="main" onClick={onRetry}>Try again</Button></div>
      </div>
    );
  }
  return (
    <div className="play-problem" role="status" onPointerDown={() => setStay(true)} onFocus={() => setStay(true)}>
      <p><strong>{blockedReason(code)}</strong></p>
      <a className="play-find" href={youtubeSearch(item.release.artist, item.track?.title ?? item.release.title)} target="_blank" rel="noreferrer"><Icon name="external" size={18} />Find on YouTube</a>
      <form onSubmit={attach}>
        <input className="field" aria-label={`YouTube link for this ${item.track ? 'track' : 'record'}`} placeholder={`Paste another link for this ${item.track ? 'track' : 'record'}`} value={url} onChange={(e) => setUrl(e.target.value)} aria-invalid={!!error} autoComplete="off" spellCheck={false} />
        <Button type="submit" disabled={busy || !url.trim()}>Play it</Button>
      </form>
      {error ? <p className="play-error" role="alert">{error}</p> : skipping ? <p className="play-skip">Next track in <span aria-hidden>{left}</span> seconds. <button type="button">Stay here</button></p> : null}
    </div>
  );
}
