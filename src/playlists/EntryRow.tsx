import { memo, useRef, type PointerEvent, type ReactNode } from 'react';
import type { Entry, Playlist } from '@shared/types';
import { SleeveArt } from '@/crate';
import { usePlayer } from '@/state/player';
import { Icon } from '@/ui';
import { entryTitle, plural, showTime, STATUS_LABEL } from './logic';
import { Menu, StatusMark, type MenuItem } from './parts';
import { playEntry, useIsCurrent } from './play';
import { usePlaylists } from './store';

const STATUSES = ['to-chop', 'chopped', 'used'] as const;
export const statusItems = (e: Entry): MenuItem[] => STATUSES.map((status) => ({ label: STATUS_LABEL[status], icon: status === e.status ? 'check' : undefined, run: () => { usePlaylists.getState().patchEntry(e, { status }); } }));

export type RowProps = {
  entry: Entry; samples: boolean; /** named in search results */ crate?: Playlist; among?: Entry[];
  onOpen: (e: Entry, rect: DOMRect) => void; menu: (e: Entry) => MenuItem[];
  onDrag?: (id: string, e: PointerEvent<HTMLElement>) => void; onNudge?: (id: string, dir: 1 | -1) => boolean;
};
/** One saved record or track, for dense work. */
export const EntryRow = memo(function EntryRow({ entry: e, samples, crate, among, onOpen, menu, onDrag, onNudge }: RowProps) {
  const art = useRef<HTMLButtonElement>(null), current = useIsCurrent(e), playing = usePlayer((s) => current && (s.state === 'playing' || s.state === 'loading'));
  const title = entryTitle(e), r = e.release;
  const open = (): void => onOpen(e, art.current!.getBoundingClientRect());
  const facts: ReactNode = samples && <>
    <span className="pl-c-status"><Menu label={`Status: ${STATUS_LABEL[e.status]}. Change it`} items={statusItems(e)} className="pl-statusbtn"><StatusMark status={e.status} />{STATUS_LABEL[e.status]}</Menu></span>
    <span className="pl-c-bpm">{e.bpm !== null && <><b>{e.bpm}</b><span className="pl-unit"> BPM</span></>}</span>
    <span className="pl-c-key"><b>{e.musicalKey}</b></span>
    <span className="pl-c-tags">{e.tags.join(', ')}</span>
    <span className="pl-c-marks" title={e.markers.map((m) => `${showTime(m.seconds)} ${m.note}`).join('\n')}>{e.markers.length > 0 && plural(e.markers.length, 'marker')}</span>
  </>;
  return <div className="pl-row" data-samples={samples} data-current={current} data-drag={!!onDrag} onKeyDown={(k) => {
    if (onNudge && k.altKey && (k.key === 'ArrowUp' || k.key === 'ArrowDown')) { k.preventDefault(); k.stopPropagation(); onNudge(e.id, k.key === 'ArrowUp' ? -1 : 1); }
  }}>
    {onDrag && <button type="button" className="iconbtn pl-handle" aria-label={`Move ${title}. Drag, or press Alt with the up and down arrows`} title="Drag to reorder" onPointerDown={(p) => onDrag(e.id, p)}><Icon name="drag" /></button>}
    <button ref={art} type="button" className="pl-rowart" aria-label={playing ? `Pause ${title}` : `Play ${title}`} title={playing ? 'Pause' : 'Play'} data-novideo={!e.video} onClick={() => void playEntry(e, { among })}><SleeveArt card={r} size="thumb" /><span><Icon name={playing ? 'pause' : 'play'} /></span></button>
    <button type="button" className="pl-rowmain" onClick={open}><b dir="auto">{title}</b><span dir="auto">{r.artist}{e.track && r.title !== title ? <i> from {r.title}</i> : null}</span></button>
    <span className="pl-c-origin"><b>{r.year ?? 'No year'}</b><span>{r.country || 'Country unknown'}</span></span>
    {crate && <span className="pl-c-crate"><span className="pl-dot" style={{ background: crate.color }} />{crate.name}</span>}
    {facts}
    <Menu label={`More for ${title}`} items={menu(e)} />
  </div>;
});
