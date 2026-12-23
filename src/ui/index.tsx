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
export function Toasts() {
  const { items, dismiss } = useToasts();
  const calm = useCalm();
  return <div className="toasts" role="status" aria-live="polite"><AnimatePresence>{items.map((t) => <motion.div key={t.id} className="toast" initial={{ opacity: 0, y: calm ? 0 : 16 }} animate={{ opacity: 1, y: 0 }} exit={{ opacity: 0 }} transition={spring.snap}>{t.text}{t.action ? <button type="button" className="btn" onClick={() => { t.action!.run(); dismiss(t.id); }}>{t.action.label}</button> : <span style={{ width: 8 }} />}</motion.div>)}</AnimatePresence></div>;
}

/**
 * The same number as a sticker on the sleeve. Orange is kept for records that few people have,
 * so flipping through a crate means looking out for orange.
 */
export const isRare = (r: Rarity): boolean => r.tier === 'rare' || r.tier === 'ghost';
const short = (n: number): string => (n < 10_000 ? count(n) : `${Math.round(n / 1000)}k`);
export const PriceSticker = ({ rarity, className = '' }: { rarity: Rarity; className?: string }) => <span className={`price ${className}`} data-rare={isRare(rarity) || undefined} data-long={(rarity.have ?? 0) > 999 || undefined} aria-hidden><b>{rarity.have === null ? '?' : short(rarity.have)}</b><i>have it</i></span>;

/** What the number means, in words. */
export const RarityLine = ({ rarity: r }: { rarity: Rarity }) => <p className="rarity" data-rare={isRare(r) || undefined}><b>{r.label}</b>{r.have !== null && <span>{count(r.have)} {r.have === 1 ? 'person has' : 'people have'} it{r.want === null ? '' : `, ${count(r.want)} want${r.want === 1 ? 's' : ''} it`}</span>}</p>;
