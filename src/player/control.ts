import { usePlayer } from '@/state/player';

/** Play or pause. Unlike the store's toggle this also stops something that is still loading. */
export function togglePlayback(): void {
  const { state, engine, toggle } = usePlayer.getState();
  if (state === 'loading') engine?.pause();
  else toggle();
}

const KEY = 'world-crate.volume';
export const savedVolume = (): number => {
  try {
    const v = Number(localStorage.getItem(KEY) ?? 100);
    return Number.isFinite(v) ? Math.min(100, Math.max(0, v)) : 100;
  } catch { return 100; }
};
export const saveVolume = (v: number): void => { try { localStorage.setItem(KEY, String(v)); } catch { /* private window: keep it for this visit only */ } };
