import type { CountryId } from '../types';
import { COUNTRIES } from './data';

/** Natural Earth shapes that belong to a country but have their own outline, by numeric id. */
const TERRITORIES: Record<CountryId, string[]> = {
  US: ['580', '850', '316', '016'],
  GB: ['239', '086', '654', '612', '660', '238', '136', '092', '796', '500', '832', '831', '833'],
  FR: ['666', '876', '663', '652', '260'],
  NL: ['534'],
  CN: ['446'],
  NZ: ['570', '184'],
  AU: ['334', '574'],
  FI: ['248'],
};
/** Shapes without a numeric id. Somaliland is drawn as Somalia and Northern Cyprus as Cyprus, following the UN list. */
const BY_NAME: Record<string, CountryId> = { Kosovo: 'XK', Somaliland: 'SO', 'N. Cyprus': 'CY', 'Indian Ocean Ter.': 'AU' };

const byShape = new Map<string, CountryId>();
for (const c of COUNTRIES) if (c.shapeId) byShape.set(c.shapeId, c.id);
for (const [id, shapes] of Object.entries(TERRITORIES)) for (const s of shapes) byShape.set(s, id);

/** The country a Natural Earth 1:50m shape belongs to. Null for land nobody can pick: Antarctica, Western Sahara, Siachen Glacier. */
export const countryForShape = (id: string | number | undefined, name: string): CountryId | null =>
  id == null ? BY_NAME[name] ?? null : byShape.get(String(id).padStart(3, '0')) ?? null;
/** True for the country's own main outline, false for a territory drawn separately. */
export const isMainShape = (id: string | number | undefined, name: string): boolean =>
  id == null ? name === 'Kosovo' : COUNTRIES.some((c) => c.shapeId === String(id).padStart(3, '0'));

/** Some places are drawn as a part of their state. Which one a piece of land is, by where it lies: [state, place, west, south, east, north]. */
const WITHIN: [CountryId, CountryId, number, number, number, number][] = [['FR', 'GP', -62, 15.6, -60.8, 16.7], ['FR', 'MQ', -61.4, 14.2, -60.6, 15], ['FR', 'GF', -55, 2, -51, 6.2], ['FR', 'RE', 55, -21.6, 56, -20.7]];
export const countryAt = (owner: CountryId | null, lon: number, lat: number): CountryId | null => WITHIN.find(([o, , w, s, e, n]) => o === owner && lon > w && lon < e && lat > s && lat < n)?.[1] ?? owner;
