/** Small pieces shared by the shelf, an open crate, the save sheet and the sample tools. */
import { useEffect, useLayoutEffect, useRef, useState, type ReactNode } from 'react';
import { createPortal } from 'react-dom';
import { AnimatePresence, motion } from 'motion/react';
import type { Entry, SampleStatus } from '@shared/types';
import { useDialog } from '@/app/useDialog';
import { spring, useCalm } from '@/lib/motion';
import { Icon, IconButton, type IconName } from '@/ui';
import { STATUS_LABEL } from './logic';

// ---------- Menu ----------
export type MenuItem = { label: string; icon?: IconName; run?: () => void; href?: string; danger?: boolean; disabled?: boolean; /** a line above it */ line?: boolean; dot?: string };
/** A button that opens a short list. Arrow keys move, Esc closes, and it always stays inside the window. */
export function Menu({ label, items, icon = 'more', children, className = '' }: { label: string; items: MenuItem[]; icon?: IconName; children?: ReactNode; className?: string }) {
  const [open, setOpen] = useState(false);
  const button = useRef<HTMLButtonElement>(null), panel = useRef<HTMLDivElement>(null);
  const calm = useCalm();
  const close = (back = true): void => { setOpen(false); if (back) button.current?.focus({ preventScroll: true }); };
  useLayoutEffect(() => {
    const el = panel.current, b = button.current;
    if (!open || !el || !b) return;
    const r = b.getBoundingClientRect(), w = el.offsetWidth, h = el.offsetHeight, vw = document.documentElement.clientWidth, vh = window.innerHeight;
    el.style.left = `${Math.max(8, Math.min(vw - w - 8, r.right - w))}px`;
    el.style.top = `${r.bottom + 6 + h > vh - 8 ? Math.max(8, r.top - h - 6) : r.bottom + 6}px`;
    el.querySelector<HTMLElement>('[role="menuitem"]:not([aria-disabled="true"])')?.focus({ preventScroll: true });
  }, [open]);
  useEffect(() => {
    if (!open) return;
    const outside = (e: Event): void => { const t = e.target as Node; if (!panel.current?.contains(t) && !button.current?.contains(t)) setOpen(false); };
    const away = (): void => setOpen(false), top = button.current?.getBoundingClientRect().top ?? 0;
    // Only when the button really moves away: a scroll that was still settling must not close it.
    const scrolled = (): void => { if (Math.abs((button.current?.getBoundingClientRect().top ?? 0) - top) > 4) setOpen(false); };
    document.addEventListener('pointerdown', outside, true); document.addEventListener('scroll', scrolled, true); window.addEventListener('resize', away); window.addEventListener('blur', away);
    return () => { document.removeEventListener('pointerdown', outside, true); document.removeEventListener('scroll', scrolled, true); window.removeEventListener('resize', away); window.removeEventListener('blur', away); };
  }, [open]);
  const onKeyDown = (e: React.KeyboardEvent): void => {
    e.stopPropagation();
    const all = [...(panel.current?.querySelectorAll<HTMLElement>('[role="menuitem"]') ?? [])], at = all.indexOf(document.activeElement as HTMLElement);
    if (e.key === 'Escape' || e.key === 'Tab') { e.preventDefault(); close(); return; }
    const to = e.key === 'ArrowDown' ? (at + 1) % all.length : e.key === 'ArrowUp' ? (at - 1 + all.length) % all.length : e.key === 'Home' ? 0 : e.key === 'End' ? all.length - 1 : -1;
    if (to >= 0) { e.preventDefault(); all[to]?.focus(); }
  };
  const inside = (i: MenuItem): ReactNode => <>{i.dot ? <span className="pl-dot" style={{ background: i.dot }} /> : i.icon ? <Icon name={i.icon} size={18} /> : null}<span>{i.label}</span></>;
  return <>
    <button ref={button} type="button" className={`${children ? 'btn' : 'iconbtn'} ${className}`} aria-haspopup="menu" aria-expanded={open} aria-label={label} title={children ? undefined : label}
      onPointerDown={(e) => e.stopPropagation()} onClick={(e) => { e.stopPropagation(); setOpen(!open); }}>{children ?? <Icon name={icon} />}</button>
    {createPortal(<AnimatePresence>{open && <motion.div ref={panel} className="pl-menu" role="menu" aria-label={label} onKeyDown={onKeyDown} onClick={(e) => e.stopPropagation()}
      initial={{ opacity: 0, y: calm ? 0 : -6 }} animate={{ opacity: 1, y: 0 }} exit={{ opacity: 0, transition: { duration: 0.08 } }} transition={calm ? { duration: 0.1 } : spring.snap}>
      {items.map((i) => i.href
        ? <a key={i.label} role="menuitem" tabIndex={-1} className="pl-menuitem" data-line={i.line} href={i.href} download onClick={() => close()}>{inside(i)}</a>
        : <button key={i.label} type="button" role="menuitem" tabIndex={-1} className="pl-menuitem" data-line={i.line} data-danger={i.danger} aria-disabled={i.disabled || undefined} onClick={() => { if (i.disabled) return; close(); i.run?.(); }}>{inside(i)}</button>)}
    </motion.div>}</AnimatePresence>, document.body)}
  </>;
}

// ---------- Sheet ----------
/** A panel over everything but the player. */
export function Sheet({ label, onClose, children, size }: { label: string; onClose: () => void; children: ReactNode; size?: 'small' }) {
  const box = useRef<HTMLDivElement>(null), calm = useCalm(), dialog = useDialog(box, onClose);
  return createPortal(<div className="pl-over" data-size={size}>
    <motion.div className="pl-scrim" initial={{ opacity: 0 }} animate={{ opacity: 1 }} exit={{ opacity: 0 }} transition={{ duration: 0.16 }} onClick={onClose} />
    <motion.div ref={box} className="pl-sheet" aria-label={label} {...dialog} onKeyDown={(e) => { dialog.onKeyDown(e); e.stopPropagation(); /* the shell must not act on keys meant for this panel */ }} initial={{ opacity: 0, y: calm ? 0 : 60 }} animate={{ opacity: 1, y: 0 }} exit={{ opacity: 0, y: calm ? 0 : 30, transition: { duration: 0.14 } }} transition={calm ? { duration: 0.12 } : spring.sheet}>{children}</motion.div>
  </div>, document.body);
}

// ---------- Choices ----------
export function Segments<T extends string>({ label, value, options, onPick }: { label: string; value: T; options: { value: T; text: ReactNode }[]; onPick: (v: T) => void }) {
  return <div className="pl-segments" role="group" aria-label={label}>{options.map((o) => <button key={o.value} type="button" aria-pressed={o.value === value} onClick={() => onPick(o.value)}>{o.text}</button>)}</div>;
}
/** Empty ring, half disc, full disc: how far a sample got. */
export const StatusMark = ({ status }: { status: SampleStatus }) => <span className="pl-mark" data-status={status} aria-hidden />;
/** Tempo, key and tags in one quiet line. Nothing is shown for what is not set. */
export function SampleFacts({ entry: e }: { entry: Entry }) {
  return <span className="pl-facts">
    <span className="pl-phonestatus"><StatusMark status={e.status} />{STATUS_LABEL[e.status]}</span>
    {e.bpm !== null && <span><b>{e.bpm}</b> BPM</span>}
    {e.musicalKey && <b>{e.musicalKey}</b>}
    {e.tags.length > 0 && <span className="pl-taglist">{e.tags.join(', ')}</span>}
  </span>;
}

// ---------- Text that turns into a field ----------
/** Saves on Enter and when I leave it. Esc keeps the old text. */
export function EditText({ value, label, max, onDone, className = '' }: { value: string; label: string; max: number; onDone: (v: string | null) => void; className?: string }) {
  const [v, setV] = useState(value), over = useRef(false);
  const end = (save: boolean): void => { if (over.current) return; over.current = true; const t = v.trim(); onDone(save && t && t !== value ? t : null); };
  return <input className={`field ${className}`} aria-label={label} value={v} maxLength={max} autoFocus onFocus={(e) => e.target.select()} onChange={(e) => setV(e.target.value)} onBlur={() => end(true)} onPointerDown={(e) => e.stopPropagation()}
    onKeyDown={(e) => { e.stopPropagation(); if (e.key !== 'Enter' && e.key !== 'Escape') return; e.preventDefault(); /* or Enter would also press the button that gets the focus back */ end(e.key === 'Enter'); }} />;
}
export function SearchField({ value, onChange, label, placeholder, first }: { value: string; onChange: (v: string) => void; label: string; placeholder: string; first?: boolean }) {
  const el = useRef<HTMLInputElement>(null);
  return <div className="pl-search"><Icon name="search" size={18} />
    <input ref={el} className="field" type="text" inputMode="search" enterKeyHint="search" aria-label={label} placeholder={placeholder} value={value} data-first={first || undefined} autoComplete="off" spellCheck={false} onChange={(e) => onChange(e.target.value)}
      onKeyDown={(e) => { if (e.key === 'Escape' && value) { e.stopPropagation(); onChange(''); } }} />
    {value && <IconButton name="close" label="Clear search" onClick={() => { onChange(''); el.current?.focus(); }} />}
  </div>;
}
