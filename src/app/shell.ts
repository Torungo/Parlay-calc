import { create } from 'zustand';

/** Small things only the shell needs. Everything shared lives in state/app.ts. */
type Shell = {
  help: boolean; // the "?" sheet
  filters: boolean; // the filter sheet on small windows
  setup: boolean; // the token steps, opened by hand or shown at the start
  /** What the shelf was opened from, so closing it goes back there. */
  under: 'map' | 'crate';
  /** The open record is on its way back into the crate, so it no longer counts as a layer. */
  leaving: boolean;
};
export const useShell = create<Shell>(() => ({ help: false, filters: false, setup: false, under: 'map', leaving: false }));
export const setShell = (p: Partial<Shell>): void => useShell.setState(p);
