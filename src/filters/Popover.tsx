import { useEffect, useId, useLayoutEffect, useRef, useState, type ReactNode } from 'react';
import { AnimatePresence, motion } from 'motion/react';
import { spring, useCalm } from '@/lib/motion';
import { Icon } from '@/ui';

type Props = {
  /** What the button says: the chosen value, or "Any genre". */
  text: string;
  label: string;
  set: boolean; onClear: () => void;
  wide?: boolean;
  /** Never shorten the text when space is tight. */
  keep?: boolean;
  children: (close: () => void) => ReactNode;
};

/** A word in the top strip that opens a panel. Focus goes in, Esc and a click outside close it, focus comes back. */
export function Popover({ text, label, set, onClear, wide, keep, children }: Props) {
  const [open, setOpen] = useState(false);
  const box = useRef<HTMLDivElement>(null);
  const trigger = useRef<HTMLButtonElement>(null);
  const panel = useRef<HTMLDivElement>(null);
  const id = useId();
  const calm = useCalm();
  const close = () => { setOpen(false); trigger.current?.focus(); };

  useEffect(() => {
    if (!open) return;
    const outside = (e: Event) => { if (!box.current?.contains(e.target as Node)) setOpen(false); };
    document.addEventListener('pointerdown', outside, true);
    document.addEventListener('focusin', outside);
    window.addEventListener('blur', outside); // a click into the video
    return () => { document.removeEventListener('pointerdown', outside, true); document.removeEventListener('focusin', outside); window.removeEventListener('blur', outside); };
  }, [open]);

  useLayoutEffect(() => {
    const el = panel.current;
    if (!open || !el) return;
    const over = el.getBoundingClientRect().right - (document.documentElement.clientWidth - 12);
    if (over > 0) el.style.marginLeft = `${-over}px`;
    (el.querySelector<HTMLElement>('input[data-first]') ?? el.querySelector<HTMLElement>('[tabindex="0"], input'))?.focus({ preventScroll: true });
  }, [open]);

  return (
    <div className="flt-pop" data-keep={keep} ref={box} onKeyDown={(e) => { if (open && e.key === 'Escape') { e.stopPropagation(); close(); } }}>
      <button type="button" ref={trigger} className="flt-trigger" data-set={set} aria-haspopup="dialog" aria-expanded={open} aria-controls={open ? id : undefined} aria-label={`${label}: ${text}`} onClick={() => setOpen(!open)}>
        <span>{text}</span>{!set && <Icon name="down" size={14} />}
      </button>
      {set && <button type="button" className="flt-clear" aria-label={`Clear ${label.toLowerCase()}`} title={`Clear ${label.toLowerCase()}`} onClick={() => { setOpen(false); onClear(); trigger.current?.focus(); }}><Icon name="close" size={14} /></button>}
      <AnimatePresence>
        {open && (
          <motion.div
            id={id} ref={panel} className="flt-panel" data-wide={wide} role="dialog" aria-label={label}
            initial={{ opacity: 0, y: calm ? 0 : -8 }} animate={{ opacity: 1, y: 0 }} exit={{ opacity: 0, transition: { duration: 0.08 } }} transition={calm ? { duration: 0.1 } : spring.snap}
          >{children(close)}</motion.div>
        )}
      </AnimatePresence>
    </div>
  );
}
