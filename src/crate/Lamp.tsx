import { memo, useEffect, useRef, useState } from 'react';

const PX = 32;
/**
 * Paints the light a cover throws: the cover itself, shrunk to a few soft pixels and faded out toward the edge. The browser
 * then stretches those pixels over the screen, which costs next to nothing. Covers come from another site, so their pixels may be drawn
 * but not read.
 */
function shine(el: HTMLCanvasElement, cover: HTMLImageElement | null): void {
  const c = el.getContext('2d')!, mid = PX / 2;
  c.globalCompositeOperation = 'source-over'; c.clearRect(0, 0, PX, PX);
  if (cover) { c.filter = 'blur(3px) saturate(1.9)'; c.drawImage(cover, 3, 3, PX - 6, PX - 6); c.filter = 'none'; }
  else { c.fillStyle = '#8f7d5f'; c.fillRect(0, 0, PX, PX); }
  const edge = c.createRadialGradient(mid, mid, 0, mid, mid, mid);
  edge.addColorStop(0, 'rgb(0 0 0 / 0.5)'); edge.addColorStop(0.45, 'rgb(0 0 0 / 0.2)'); edge.addColorStop(1, 'transparent');
  c.globalCompositeOperation = 'destination-in'; c.fillStyle = edge; c.fillRect(0, 0, PX, PX);
}

/**
 * The light over the crate. It takes on the colors of the cover in front, once the crate has come to rest.
 * Two small canvases trade places by opacity.
 */
export const Lamp = memo(function Lamp({ src, resting = true, className = '' }: { src: string | null; resting?: boolean; className?: string }) {
  const [front, setFront] = useState<0 | 1 | null>(null), layers = useRef<(HTMLCanvasElement | null)[]>([null, null]), shown = useRef<string | null | undefined>(undefined), now = useRef<0 | 1 | null>(null);
  useEffect(() => {
    if (!resting || shown.current === src) return;
    let gone = false;
    const t = setTimeout(async () => {
      let cover: HTMLImageElement | null = null;
      if (src) { cover = new Image(); cover.decoding = 'async'; cover.src = src; await cover.decode().catch(() => { cover = null; }); }
      if (gone) return;
      shown.current = src;
      const back = now.current === 0 ? 1 : 0;
      shine(layers.current[back]!, cover);
      now.current = back; setFront(back);
    }, 90);
    return () => { gone = true; clearTimeout(t); };
  }, [src, resting]);
  return <div className={`lamp ${className}`} aria-hidden>{([0, 1] as const).map((i) => <canvas key={i} ref={(el) => { layers.current[i] = el; }} width={PX} height={PX} data-on={i === front} />)}</div>;
});
