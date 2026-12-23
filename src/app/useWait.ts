import { useEffect, useState } from 'react';
import { api } from '@/engine/api';

/** Whole seconds until Discogs may be asked again, while I am waiting for it. Null when its limit is not what takes the time. */
export function useWait(active: boolean): number | null {
  const [left, setLeft] = useState<number | null>(null);
  useEffect(() => {
    if (!active) { setLeft(null); return; }
    const look = () => { const ms = api.wait(); setLeft(ms > 1500 ? Math.ceil(ms / 1000) : null); };
    look();
    const t = setInterval(look, 500);
    return () => clearInterval(t);
  }, [active]);
  return left;
}
