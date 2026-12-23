import { useRef } from 'react';
import { motion } from 'motion/react';
import { spring, useCalm } from '@/lib/motion';
import { IconButton } from '@/ui';
import { setShell } from './shell';
import { SHORTCUTS } from './shortcuts';
import { useDialog } from './useDialog';

export function Help() {
  const calm = useCalm();
  const ref = useRef<HTMLDivElement>(null);
  const close = () => setShell({ help: false });
  const dialog = useDialog(ref, close);
  return (
    <motion.div className="app-help-back" initial={{ opacity: 0 }} animate={{ opacity: 1 }} exit={{ opacity: 0, transition: { duration: 0.1 } }} onClick={(e) => { if (e.target === e.currentTarget) close(); }}>
      <motion.div className="app-help" ref={ref} aria-label="Keyboard shortcuts" {...dialog} initial={{ y: calm ? 0 : 16 }} animate={{ y: 0 }} transition={spring.snap}>
        <header><h2>Keyboard</h2><IconButton name="close" label="Close" onClick={close} data-first /></header>
        <dl>{SHORTCUTS.map((r) => <div key={r.does}><dt>{r.show.map((k) => <kbd key={k}>{k}</kbd>)}</dt><dd>{r.does}</dd></div>)}</dl>
        <button type="button" className="app-help-token" onClick={() => setShell({ help: false, setup: true })}>Change or remove the Discogs token</button>
      </motion.div>
    </motion.div>
  );
}
