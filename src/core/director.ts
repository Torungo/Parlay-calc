/** Moves the camera when the store says I go somewhere, and leaves room for the words. */
import type { CountryId } from '@shared/types';
import places from './places.json';
import { LANDED, landingRadius, ORBIT, type Shot } from './rig';
import type { Layer, Stage } from './stage';
import { useStore, type State } from './store';

export const PLACES = places as unknown as Record<CountryId, [lon: number, lat: number, halfSize: number]>;
/** Open water, far from any land: this is where my own crates stand. */
const NOWHERE: [number, number, number] = [-128, -36, 3];
/** Wide enough for words on the left and the picture on the right. Otherwise the picture is on top and the words are below. */
export const isWide = (w: number, h: number): boolean => w >= 900 || (w > h * 1.25 && w >= 700);

/** Where the picture sits on the screen, in half screens, and how much further away the camera stands. */
function layout(s: State, w: number, h: number): { sx: number; sy: number; dist: number } {
  const wide = isWide(w, h);
  if (!wide && s.playing && !s.wall) return { sx: 0, sy: 0.05, dist: Math.max(1, h / w) * (s.view === 'planet' ? 1.05 : 0.95) }; // the player is above the picture, and the words are below it
  if (s.view === 'planet') return wide ? { sx: 0.3, sy: 0, dist: Math.max(1, 1.35 / (w / h)) } : { sx: 0, sy: 0.24, dist: Math.max(1, (h / w) * 0.74) };
  if (s.wall) return wide ? { sx: 0, sy: 0.02, dist: 1.75 } : { sx: 0, sy: 0.1, dist: 2.3 };
  if (s.view === 'mine' && !s.mine) return wide ? { sx: 0.36, sy: 0.02, dist: 1.25 } : { sx: 0, sy: 0.4, dist: 1.9 };
  return wide ? { sx: 0.3, sy: 0.04, dist: Math.max(1, 1.5 / (w / h)) } : { sx: 0, sy: 0.285, dist: Math.max(1, (h / w) * 0.78) };
}

export function direct(stage: Stage, layers: { planet: Layer; crate: Layer }): () => void {
  const { rig } = stage;
  let at: string | null = null;
  const orbit = (): Partial<Shot> => ({ ...ORBIT, radius: rig.now.radius, dist: (ORBIT.dist / ORBIT.radius) * rig.now.radius });
  const look = (s: State): void => {
    const to = s.view === 'planet' ? 'orbit' : s.country ?? 'mine', l = layout(s, stage.width, stage.height);
    Object.assign(rig.nudge, l); stage.lead = s.view === 'planet' ? layers.planet : layers.crate;
    if (to === at) { stage.wake(); return; }
    const first = at === null; at = to;
    if (to === 'orbit') { if (!first) void rig.fly(orbit(), stage.calm ? 0 : 1.35, -1); }
    else { const [lon, lat, size] = PLACES[to] ?? NOWHERE; void rig.fly({ lon, lat, radius: landingRadius(size), ...LANDED }, stage.calm ? 0 : rig.landed > 0.5 ? 1.7 : 1.6, rig.landed > 0.5 ? 0 : 1); }
    stage.wake();
  };
  const onSize = () => look(useStore.getState());
  look(useStore.getState()); window.addEventListener('resize', onSize);
  const off = useStore.subscribe(look);
  return () => { off(); window.removeEventListener('resize', onSize); };
}
