import topologyUrl from 'world-atlas/countries-50m.json?url';
import { buildWorld, project, type CountriesTopology, type Shape, type World } from './geometry';

let loading: Promise<World> | null = null;
/** Loaded and projected once per page. A failed load can be tried again. */
export const loadWorld = (): Promise<World> => (loading ??= fetch(topologyUrl)
  .then((r) => { if (!r.ok) throw new Error(`Map file: ${r.status}`); return r.json() as Promise<CountriesTopology>; })
  .then(buildWorld)
  .catch((e: unknown) => { loading = null; throw e; }));

const FULL: Record<string, string> = {
  'Faeroe Is.': 'Faroe Islands', 'Fr. Polynesia': 'French Polynesia', 'N. Mariana Is.': 'Northern Mariana Islands', 'U.S. Virgin Is.': 'US Virgin Islands', 'British Virgin Is.': 'British Virgin Islands', 'Falkland Is.': 'Falkland Islands',
  'Cayman Is.': 'Cayman Islands', 'Turks and Caicos Is.': 'Turks and Caicos Islands', 'Cook Is.': 'Cook Islands', 'Pitcairn Is.': 'Pitcairn Islands', 'Wallis and Futuna Is.': 'Wallis and Futuna', 'St. Pierre and Miquelon': 'Saint Pierre and Miquelon',
  'S. Geo. and the Is.': 'South Georgia', 'Br. Indian Ocean Ter.': 'British Indian Ocean Territory', 'Fr. S. Antarctic Lands': 'French Southern Lands', 'St-Martin': 'Saint Martin', 'St-Barthélemy': 'Saint Barthélemy', 'Indian Ocean Ter.': 'Christmas Island',
  'Heard I. and McDonald Is.': 'Heard Island', 'N. Cyprus': 'Northern Cyprus', Macao: 'Macau',
};
/** Overseas France is part of the French outline, so it is told apart by place. */
const FRENCH: [string, number, number][] = [['French Guiana', -53.1, 3.9], ['Guadeloupe', -61.5, 16.2], ['Martinique', -61, 14.65], ['Reunion', 55.5, -21.1], ['Mayotte', 45.15, -12.8]];

/** "Greenland" when the pointer is on land that belongs to a country but is not its mainland. */
export function territoryAt(shape: Shape | null, x: number, y: number): string | null {
  if (!shape?.country) return null;
  if (!shape.main) return FULL[shape.name] ?? shape.name;
  if (shape.country !== 'FR') return null;
  for (const [name, lon, lat] of FRENCH) { const [px, py] = project(lon, lat); if (Math.hypot(px - x, py - y) < 9) return name; }
  return null;
}
