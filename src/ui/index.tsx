import type { ButtonHTMLAttributes, ReactNode } from 'react';
import { AnimatePresence, motion } from 'motion/react';
import type { Rarity } from '@shared/types';
import { count } from '@/lib/format';
import { spring, useCalm } from '@/lib/motion';
import { useToasts } from '@/state/toasts';
import { Icon, type IconName } from './icons';
import './ui.css';

export { Icon, type IconName };
type B = ButtonHTMLAttributes<HTMLButtonElement>;
export const Button = ({ kind, icon, children, className = '', ...r }: B & { kind?: 'main' | 'quiet'; icon?: IconName; children: ReactNode }) => <button type="button" className={`btn ${kind ?? ''} ${className}`} {...r}>{icon && <Icon name={icon} />}{children}</button>;
export const IconButton = ({ name, label, className = '', ...r }: B & { name: IconName; label: string }) => <button type="button" aria-label={label} title={label} className={`iconbtn ${className}`} {...r}><Icon name={name} /></button>;
/** The Discogs "have" count as a price sticker. */
export const RaritySticker = ({ rarity }: { rarity: Rarity }) => rarity.have === null
  ? <span className="sticker" data-unknown title={rarity.label}><span><b>?</b><br />have it</span></span>
  : <span className="sticker" title={`${rarity.label}. ${count(rarity.have)} people on Discogs have it${rarity.want === null ? '' : `, ${count(rarity.want)} want it`}.`}><span><b>{count(rarity.have)}</b><br />have it</span></span>;

export function Toasts() {
  const { items, dismiss } = useToasts();
  const calm = useCalm();
  return <div className="toasts" role="status" aria-live="polite"><AnimatePresence>{items.map((t) => <motion.div key={t.id} className="toast" initial={{ opacity: 0, y: calm ? 0 : 16 }} animate={{ opacity: 1, y: 0 }} exit={{ opacity: 0 }} transition={spring.snap}>{t.text}{t.action ? <button type="button" className="btn" onClick={() => { t.action!.run(); dismiss(t.id); }}>{t.action.label}</button> : <span style={{ width: 8 }} />}</motion.div>)}</AnimatePresence></div>;
}
