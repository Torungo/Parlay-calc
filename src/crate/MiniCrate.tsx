import type { CSSProperties } from 'react';
import type { MiniCrateProps } from '@/props';
import { count } from '@/lib/format';
import { SleeveArt } from './SleeveArt';
import './mini.css';

/** A crate seen from the front: sleeve tops, one tab, a dark board with a colored rim. Fills the width it is given. */
export function MiniCrate({ playlist: p, covers, size = 'lg' }: MiniCrateProps) {
  const show = covers.slice(0, 4), noun = p.type === 'samples' ? 'sample' : 'song';
  return <div className="crate-mini" data-size={size} style={{ '--edge': p.color } as CSSProperties}>
    <div className="crate-mini-top" aria-hidden>
      {p.label && <><span className="crate-mini-tab"><span dir="auto">{p.label}</span></span><span className="crate-mini-card" /></>}
      {show.map((c, i) => <span key={i} className="crate-mini-sleeve" data-at={i} style={{ zIndex: 9 - i }}>{c ? <SleeveArt card={{ cover: c, thumb: c, title: p.name, artist: String(i) }} size="thumb" /> : <i />}<b /></span>)}
    </div>
    <div className="crate-mini-face">
      <span className="crate-mini-name" dir="auto" title={p.name}>{p.name}</span>
      <span className="crate-mini-count">{p.count === 0 ? 'Empty' : `${count(p.count)} ${noun}${p.count === 1 ? '' : 's'}`}</span>
    </div>
  </div>;
}
