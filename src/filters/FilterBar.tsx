import { useRef } from 'react';
import { createPortal } from 'react-dom';
import { AnimatePresence, motion } from 'motion/react';
import { setShell, useShell } from '@/app/shell';
import { useDialog } from '@/app/useDialog';
import { useMedia } from '@/app/useMedia';
import { decadeName } from '@/lib/format';
import { spring, useCalm } from '@/lib/motion';
import { useApp } from '@/state/app';
import { Button, Icon, IconButton } from '@/ui';
import { CLEAR, DecadeOptions, GenreOptions, ModeOptions, RaritySlider, setFilters } from './controls';
import { Popover } from './Popover';
import { StylePicker } from './StylePicker';
import { activeCount, modeWords, RARITY_MID, rarityWords } from './words';
import './filters.css';

/** Below this the words no longer fit in the strip and everything moves into one sheet. */
export const INLINE = '(min-width: 1200px)';

export function FilterBar() {
  return useMedia(INLINE) ? <Inline /> : <Compact />;
}

function Inline() {
  const f = useApp((s) => s.filters);
  return (
    <div className="flt" role="group" aria-label="Filters">
      <Popover label="Genre" text={f.genre ?? 'Any genre'} set={f.genre !== null} onClear={() => setFilters({ genre: null })} wide>{(close) => <GenreOptions onDone={close} />}</Popover>
      <Popover label="Style" text={f.style ?? 'Any style'} set={f.style !== null} onClear={() => setFilters({ style: null })}>
        {(close) => <StylePicker autoFocus genre={f.genre} value={f.style} onPick={(style) => { if (style !== f.style) setFilters({ style }); close(); }} />}
      </Popover>
      <Popover keep label="Decade" text={decadeName(f.decade)} set={f.decade !== null} onClear={() => setFilters({ decade: null })}>{(close) => <DecadeOptions onDone={close} />}</Popover>
      <Popover label="Where the music is from" text={modeWords(f.mode)} set={f.mode !== 'released'} onClear={() => setFilters({ mode: 'released' })}>{(close) => <ModeOptions onDone={close} />}</Popover>
      <Popover label="Rarity" text={rarityWords(f.rarity)} set={f.rarity !== RARITY_MID} onClear={() => setFilters({ rarity: RARITY_MID })}>{() => <RaritySlider />}</Popover>
      {activeCount(f) > 1 && <button type="button" className="flt-all" onClick={() => setFilters(CLEAR)}>Clear all</button>}
    </div>
  );
}

function Compact() {
  const n = useApp((s) => activeCount(s.filters));
  const open = useShell((s) => s.filters);
  return (
    <>
      <button type="button" className="flt-open" data-set={n > 0} aria-haspopup="dialog" aria-expanded={open} aria-label={n ? `Filters, ${n} set` : 'Filters'} onClick={() => setShell({ filters: true })}><Icon name="filter" /><span className="flt-open-word">Filters</span>{n > 0 && <b>{n}</b>}</button>
      {createPortal(<AnimatePresence>{open && <Sheet key="sheet" />}</AnimatePresence>, document.body)}
    </>
  );
}

function Sheet() {
  const f = useApp((s) => s.filters);
  const calm = useCalm();
  const ref = useRef<HTMLDivElement>(null);
  const close = () => setShell({ filters: false });
  const dialog = useDialog(ref, close);
  return (
    <>
      <motion.div className="flt-scrim" onClick={close} initial={{ opacity: 0 }} animate={{ opacity: 1 }} exit={{ opacity: 0 }} transition={{ duration: 0.15 }} />
      <motion.div className="flt-sheet" ref={ref} aria-label="Filters" {...dialog} initial={calm ? { opacity: 0 } : { y: '100%' }} animate={calm ? { opacity: 1 } : { y: 0 }} exit={calm ? { opacity: 0 } : { y: '100%' }} transition={calm ? { duration: 0.12 } : spring.sheet}>
        <header><h2>Filters</h2>{activeCount(f) > 0 && <Button kind="quiet" onClick={() => setFilters(CLEAR)}>Clear all</Button>}<IconButton name="close" label="Close filters" onClick={close} /></header>
        <div className="flt-sheet-body">
          <section><h3>Decade</h3><DecadeOptions columns={4} /></section>
          <section><h3>Genre</h3><GenreOptions /></section>
          <section><h3>Style{f.style && <span>{f.style}</span>}</h3><StylePicker key={f.genre} genre={f.genre} value={f.style} onPick={(style) => { if (style !== f.style) setFilters({ style }); }} /></section>
          <section><h3>Where the music is from</h3><ModeOptions /></section>
          <section><h3>Rarity</h3><RaritySlider /></section>
        </div>
        <footer><Button kind="main" onClick={close}>Done</Button></footer>
      </motion.div>
    </>
  );
}
