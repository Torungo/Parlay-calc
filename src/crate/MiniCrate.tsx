import { memo, type CSSProperties } from 'react';
import type { MiniCrateProps } from '@/props';
import { count } from '@/lib/format';
import { MINI } from './mini';
import { SleeveArt } from './SleeveArt';
import './mini.css';

/** The outline of a crate that is not there yet. */
export const GhostCrate = () => <svg className="crate-ghostbox" viewBox={MINI.view} aria-hidden><polygon points={MINI.back} />{MINI.walls.map((w) => <polygon key={w} points={w} />)}<polygon points={MINI.front} /></svg>;

/** One of my crates, standing on a shelf. Fills the width it is given. */
export const MiniCrate = memo(function MiniCrate({ playlist: p, covers, size = 'lg' }: MiniCrateProps) {
  const show = covers.slice(0, MINI.sleeves.length), noun = p.type === 'samples' ? 'sample' : 'song';
  return <div className="crate-mini" data-size={size} style={{ '--edge': p.color, aspectRatio: MINI.ratio } as CSSProperties}>
    <div className="crate-mini-top" aria-hidden>
      <svg className="crate-mini-box" viewBox={MINI.view}>
        <polygon points={MINI.floor} fill="#050505" /><polygon className="crate-mini-back" points={MINI.back} />
        {MINI.walls.map((w) => <polygon key={w} className="crate-mini-wall" points={w} />)}{MINI.rims.map((r) => <polygon key={r} className="crate-mini-rim" points={r} />)}
      </svg>
      {p.label && <>
        <span className="crate-mini-card" style={MINI.card} />
        <span className="crate-mini-tab" style={{ ...MINI.tab, left: MINI.card.left }}><span dir="auto">{p.label}</span></span>
      </>}
      {show.map((c, i) => <span key={i} className="crate-mini-sleeve" style={{ ...MINI.sleeves[i], zIndex: 9 - i, '--i': i } as CSSProperties}>{c ? <SleeveArt card={{ cover: c, thumb: c, title: p.name, artist: String(i) }} size="thumb" /> : <i />}<b /></span>)}
    </div>
    <div className="crate-mini-face" style={MINI.face}>
      <span className="crate-mini-name" title={p.name}><span dir="auto">{p.name}</span></span>
      <span className="crate-mini-count">{p.count === 0 ? 'Empty' : `${count(p.count)} ${noun}${p.count === 1 ? '' : 's'}`}</span>
    </div>
  </div>;
});
