import { AnimatePresence } from 'motion/react';
import type { Entry } from '@shared/types';
import { IconButton } from '@/ui';
import { CratePicker } from './CratePicker';
import { entryTitle } from './logic';
import { Sheet } from './parts';
import { usePlaylists } from './store';

/** Choose the crate a saved record moves to. */
export function MoveSheet({ entry, onClose }: { entry: Entry | null; onClose: () => void }) {
  return <AnimatePresence>{entry && <Sheet key={entry.id} label="Move to another crate" onClose={onClose}>
    <header className="pl-savehead"><div><h2>Move to another crate</h2><p dir="auto"><b>{entryTitle(entry)}</b> {entry.release.artist}</p></div><IconButton name="close" label="Close" onClick={onClose} /></header>
    <CratePicker not={entry.playlistId} verb="move" onPick={(p) => { onClose(); void usePlaylists.getState().moveEntry(entry, p.id); }} />
  </Sheet>}</AnimatePresence>;
}
