import { useEffect, useMemo, useRef, useState } from 'react';
import { AnimatePresence } from 'motion/react';
import type { Playlist } from '@shared/types';
import { flySleeve, SleeveArt } from '@/crate';
import { sameThing } from '@/engine/crates/store';
import { useApp, type SaveRequest } from '@/state/app';
import { toast } from '@/state/toasts';
import { IconButton } from '@/ui';
import { CratePicker } from './CratePicker';
import { Segments, Sheet } from './parts';
import { usePlaylists } from './store';
import './playlists.css';

/** Opens whenever something asks to be saved (useApp.saving). S then Enter puts it in the crate I used last. */
export function SaveSheet() {
  const saving = useApp((s) => s.saving);
  const n = useRef(0), last = useRef<SaveRequest | null>(null);
  if (saving && saving !== last.current) n.current++;
  last.current = saving;
  // Known before the first S, so S then Enter works however fast I am.
  useEffect(() => { if (usePlaylists.getState().status === 'idle') void usePlaylists.getState().load(); }, []);
  useEffect(() => { if (saving) void usePlaylists.getState().load(); }, [saving]);
  return <AnimatePresence>{saving && <Saving key={n.current} req={saving} />}</AnimatePresence>;
}

function Saving({ req }: { req: SaveRequest }) {
  const { card, track } = req;
  const [whole, setWhole] = useState(!track);
  const art = useRef<HTMLSpanElement>(null), alive = useRef(true);
  useEffect(() => { alive.current = true; return () => { alive.current = false; }; }, []);
  const entries = usePlaylists((s) => s.entries);
  const mine = useMemo(() => ({ release: card, track: whole || !track ? null : { key: track.key, position: track.position, title: track.title, duration: track.duration } }), [card, track, whole]);
  const has = useMemo(() => new Set(Object.entries(entries).filter(([, l]) => l.some((e) => sameThing(e, mine))).map(([id]) => id)), [entries, mine]);
  const close = (): void => { if (useApp.getState().saving === req) useApp.getState().endSave(); };

  const pick = async (p: Playlist, to: DOMRect): Promise<void> => {
    const from = req.from ?? art.current?.getBoundingClientRect() ?? null;
    const store = usePlaylists.getState();
    const what = { ...mine, video: whole === !track ? req.video : null }; // the track's video is not the record's
    const got = await store.addEntry(p.id, what);
    if (!got) return;
    const { entry } = got;
    if (got.existing) {
      const other = entry.release.id !== card.id; // the same song, saved from another release
      toast(`${mine.track?.title ?? card.title} is already in ${p.name}${other ? ', from another release' : ''}`, other ? { label: 'Save anyway', run: () => { void store.addEntry(p.id, what, true).then((r) => { if (r) toast(`Saved to ${p.name}`); }); } } : undefined);
      close(); return;
    }
    // Playable later without another look: ask Discogs for the video now, quietly.
    if (!entry.video) void store.findVideo(entry).catch(() => {});
    if (from && alive.current) await flySleeve({ cover: card.thumb ?? card.cover, from, to });
    toast(`Saved to ${p.name}`, { label: 'Undo', run: () => { void usePlaylists.getState().removeEntry(entry, true); } });
    close();
  };

  return <Sheet label="Save to a crate" onClose={close}>
    <header className="pl-savehead">
      <span ref={art} className="pl-art"><SleeveArt card={card} size="thumb" /></span>
      <div><h2>Save to a crate</h2><p dir="auto"><b>{whole || !track ? card.title : track.title}</b> {card.artist}</p></div>
      <IconButton name="close" label="Close" onClick={close} />
    </header>
    {track && <Segments label="What to save" value={whole ? 'whole' : 'track'} onPick={(v) => setWhole(v === 'whole')} options={[{ value: 'track', text: 'This track' }, { value: 'whole', text: 'Whole record' }]} />}
    <CratePicker onPick={pick} has={has} verb="save" />
  </Sheet>;
}
