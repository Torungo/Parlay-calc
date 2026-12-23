import topologyUrl from 'world-atlas/countries-50m.json?url';
import type { Shape, World } from './geometry';
import type { Palette } from './heat';
import type { Load } from './map.worker';
import type { Job, Painted } from './painter';

/** The outlines, and someone who draws them. Pictures come back in the order they were asked for. */
export type Atlas = { world: World; draw: (job: Job) => Promise<Painted> };
let loading: Promise<Atlas> | null = null;

const open = (palette: Palette): Promise<Atlas> => new Promise((done, fail) => {
  const worker = new Worker(new URL('./map.worker.ts', import.meta.url), { type: 'module' });
  worker.onerror = (e) => { worker.terminate(); fail(new Error(e.message)); };
  worker.onmessage = ({ data }: MessageEvent<World | string>) => {
    if (typeof data === 'string') { worker.terminate(); fail(new Error(data)); return; }
    const waiting: ((p: Painted) => void)[] = [];
    worker.onmessage = (e: MessageEvent<Painted>) => waiting.shift()?.(e.data);
    done({ world: data, draw: (job) => new Promise((r) => { waiting.push(r); worker.postMessage(job); }) });
  };
  worker.postMessage({ url: new URL(topologyUrl, location.href).href, palette } satisfies Load);
});
/** Opened once per page. A failed load can be tried again. */
export const openAtlas = (palette: Palette): Promise<Atlas> => (loading ??= open(palette).catch((e: unknown) => { loading = null; throw e; }));

const FULL: Record<string, string> = {
  'Faeroe Is.': 'Faroe Islands', 'Fr. Polynesia': 'French Polynesia', 'N. Mariana Is.': 'Northern Mariana Islands', 'U.S. Virgin Is.': 'US Virgin Islands', 'British Virgin Is.': 'British Virgin Islands', 'Falkland Is.': 'Falkland Islands',
  'Cayman Is.': 'Cayman Islands', 'Turks and Caicos Is.': 'Turks and Caicos Islands', 'Cook Is.': 'Cook Islands', 'Pitcairn Is.': 'Pitcairn Islands', 'Wallis and Futuna Is.': 'Wallis and Futuna', 'St. Pierre and Miquelon': 'Saint Pierre and Miquelon',
  'S. Geo. and the Is.': 'South Georgia', 'Br. Indian Ocean Ter.': 'British Indian Ocean Territory', 'Fr. S. Antarctic Lands': 'French Southern Lands', 'St-Martin': 'Saint Martin', 'St-Barthélemy': 'Saint Barthélemy', 'Indian Ocean Ter.': 'Christmas Island',
  'Heard I. and McDonald Is.': 'Heard Island', 'N. Cyprus': 'Northern Cyprus', Macao: 'Macau',
};
/** "Greenland" when the pointer is on land that belongs to a country but is not its mainland. */
export function territoryAt(world: World, shape: Shape | null, x: number, y: number): string | null {
  if (!shape?.country) return null;
  if (!shape.main) return FULL[shape.name] ?? shape.name;
  return shape.country === 'FR' ? world.overseas.find(({ at }) => Math.hypot(at[0] - x, at[1] - y) < 9)?.name ?? null : null;
}
