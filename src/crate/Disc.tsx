import { memo, useEffect, useRef } from 'react';
import { animate, type AnimationPlaybackControls } from 'motion/react';
import { useCalm } from '@/lib/motion';

const REV = 60_000 / (100 / 3); // one turn at 33 1/3 rpm
/** Vinyl colors are a fact about the pressing, read from the Discogs format text, so they sit outside the interface palette. */
const COLORS: Record<string, string> = { red: '#a3211d', blue: '#1f4e96', green: '#2a6b3c', yellow: '#d2b22e', orange: '#c65b1c', white: '#dcd9d1', clear: '#8d9292', transparent: '#8d9292', translucent: '#8d9292', gold: '#a98a3a', silver: '#9b9c9c', grey: '#6c6b69', gray: '#6c6b69', pink: '#cf7f98', purple: '#5a3a7a', brown: '#5b3a24', violet: '#5a3a7a', turquoise: '#2f8c8a', cream: '#d9cfb2', bronze: '#7d5a35' };
export function vinylColor(text: string | null): string | null {
  for (const w of text?.toLowerCase().split(/[^a-z]+/) ?? []) if (COLORS[w]) return COLORS[w];
  return null;
}

export const Disc = memo(function Disc({ playing, vinyl, label, catno, title }: { playing: boolean; vinyl: string | null; label: string | null; catno: string | null; title: string }) {
  const turn = useRef<HTMLDivElement>(null), spin = useRef<Animation | null>(null), rate = useRef(0), calm = useCalm();
  useEffect(() => {
    if (calm) { spin.current?.cancel(); spin.current = null; rate.current = 0; return; }
    if (!spin.current) { if (!playing) return; spin.current = turn.current!.animate([{ transform: 'rotate(0turn)' }, { transform: 'rotate(1turn)' }], { duration: REV, iterations: Infinity }); spin.current.playbackRate = rate.current; }
    // The platter takes a moment to come up to speed and to stop.
    const a = spin.current; a.play();
    const c: AnimationPlaybackControls = animate(rate.current, playing ? 1 : 0, { duration: playing ? 0.7 : 1.1, ease: 'easeOut', onUpdate: (v) => { rate.current = v; a.playbackRate = v; }, onComplete: () => { if (!playing) a.pause(); } });
    return () => c.stop();
  }, [playing, calm]);
  useEffect(() => () => { spin.current?.cancel(); spin.current = null; rate.current = 0; }, []);
  const color = vinylColor(vinyl);
  return <div className="rec-disc" data-spinning={playing && !calm} data-color={!!color} style={color ? ({ '--vinyl': color } as React.CSSProperties) : undefined} aria-hidden>
    <div ref={turn} className="rec-disc-turn">
      <div className="rec-disc-label"><b dir="auto">{label ?? title}</b>{catno && <span>{catno}</span>}<i /></div>
    </div>
    <div className="rec-disc-sheen" />
  </div>;
});
