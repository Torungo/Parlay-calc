import type { ReactNode } from 'react';
import { motion } from 'motion/react';
import { spring, useCalm } from '@/lib/motion';

/** A surface that rises from the bottom over the map. The spring picks up from wherever it is, so it can be turned around midway. */
export function Sheet({ className, label, children }: { className: string; label: string; children: ReactNode }) {
  const calm = useCalm();
  const away = calm ? { opacity: 0 } : { y: '105%' };
  return <motion.section className={className} aria-label={label} initial={away} animate={calm ? { opacity: 1 } : { y: 0 }} exit={away} transition={calm ? { duration: 0.12 } : spring.sheet}>{children}</motion.section>;
}
