import type { CountryId } from '../types';
import { COUNTRIES } from './data';

/** Natural Earth shapes that belong to one of the 197 but have their own outline, by numeric id. */
const TERRITORIES: Record<CountryId, string[]> = {
  US: ['580', '850', '316', '016', '630'],
  GB: ['239', '086', '654', '612', '660', '238', '136', '060', '092', '796', '500', '832', '831', '833'],
  FR: ['666', '876', '663', '652', '258', '540', '260'],
  NL: ['533', '531', '534'],
  DK: ['304', '234'],
  CN: ['344', '446'],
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
