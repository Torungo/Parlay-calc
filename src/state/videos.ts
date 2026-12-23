import type { Video } from '@shared/types';

/** A link I pasted for a track. The player and an open record can both save one, so each hears about the other's. */
type Pasted = (releaseId: number, key: string, video: Video) => void;
const heard = new Set<Pasted>();
export const onPasted = (f: Pasted): (() => void) => { heard.add(f); return () => { heard.delete(f); }; };
export const tellPasted: Pasted = (...a) => heard.forEach((f) => f(...a));
