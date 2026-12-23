import { useEffect } from 'react';
import { api } from '@shared/api';
import { useApp } from '@/state/app';

const EVERY = 4000;
const AFTER_ERROR = 12_000;

/**
 * Fills the map: asks for the counts of the current filters every 4 s until all countries are done.
 * Runs only while the map can be seen, so the background queue on the server rests while I dig.
 */
export function useCounts(active: boolean): void {
  const { genre, style, decade, mode } = useApp((s) => s.filters); // rarity does not change how many records exist
  useEffect(() => { useApp.setState({ counts: null }); }, [genre, style, decade, mode]);
  useEffect(() => {
    if (!active) return;
    let timer: ReturnType<typeof setTimeout> | undefined;
    let ctl: AbortController | null = null;
    let complete = false;
    const ask = async () => {
      clearTimeout(timer);
      if (document.hidden || complete) return;
      ctl?.abort();
      const mine = (ctl = new AbortController());
      try {
        const counts = await api.counts(useApp.getState().filters, mine.signal);
        if (mine.signal.aborted) return;
        useApp.setState({ counts });
        complete = counts.done >= counts.total;
        if (!complete) timer = setTimeout(ask, EVERY);
      } catch (e) {
        if ((e as Error).name !== 'AbortError') timer = setTimeout(ask, AFTER_ERROR);
      }
    };
    const seen = () => { if (document.hidden) { clearTimeout(timer); ctl?.abort(); } else void ask(); };
    document.addEventListener('visibilitychange', seen);
    void ask();
    return () => { document.removeEventListener('visibilitychange', seen); clearTimeout(timer); ctl?.abort(); };
  }, [active, genre, style, decade, mode]);
}
