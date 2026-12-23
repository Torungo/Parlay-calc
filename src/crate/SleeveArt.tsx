import { memo, useState } from 'react';
import type { SleeveArtProps } from '@/props';
import { hash } from './hash';
import './sleeve.css';

const failed = new Map<string, number>(); // when an image did not come. It may have been the connection, so it is asked for again a minute later
const gone = (u: string): boolean => Date.now() - (failed.get(u) ?? 0) < 60_000;
const shown = new Set<string>(); // already decoded once: no fade the next time

function Img({ src, priority, over, onFail }: { src: string; priority: boolean; over: boolean; onFail: () => void }) {
  const [ready, setReady] = useState(() => shown.has(src));
  return <img className="crate-art-img" referrerPolicy="no-referrer" data-ready={ready || !over} data-over={over} src={src} alt="" draggable={false} decoding="async" fetchPriority={priority ? 'high' : 'low'}
    onLoad={() => { shown.add(src); setReady(true); }} onError={() => { failed.set(src, Date.now()); onFail(); }} />;
}

/** The front of a sleeve. Without a cover on Discogs it is a plain die-cut shop sleeve that says so. */
export const SleeveArt = memo(function SleeveArt({ card, size = 'full', priority = false }: SleeveArtProps) {
  const [, again] = useState(0);
  const fail = () => again((n) => n + 1);
  const ok = (u: string | null) => (u && !gone(u) ? u : null);
  const thumb = ok(card.thumb), cover = ok(card.cover);
  const small = thumb ?? cover, big = size === 'full' ? cover ?? thumb : null;
  if (!small && !big) return <PlainSleeve title={card.title} artist={card.artist} lost={!!(card.thumb ?? card.cover)} />;
  return <span className="crate-art">
    {small && small !== big && <Img key={small} src={small} priority={priority} over={false} onFail={fail} />}
    {big && <Img key={big} src={big} priority={priority} over={small !== big} onFail={fail} />}
  </span>;
});

function PlainSleeve({ title, artist, lost }: { title: string; artist: string; lost: boolean }) {
  const h = hash(title + artist);
  return <span className="crate-art crate-plain" data-stock={h % 4} data-type={(h >>> 4) % 3} aria-hidden>
    <span className="crate-plain-hole"><i /></span>
    <span className="crate-plain-text"><b dir="auto">{title}</b><span dir="auto">{artist}</span></span>
    <span className="crate-plain-note">{lost ? 'The cover did not load' : 'No cover on Discogs'}</span>
  </span>;
}
