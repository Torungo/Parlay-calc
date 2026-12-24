import { readFileSync } from 'node:fs';
import { createRequire } from 'node:module';
import { geoBounds, geoContains, geoDistance } from 'd3-geo';
import type { FeatureCollection, Geometry } from 'geojson';
import { feature } from 'topojson-client';
import type { GeometryCollection, Topology } from 'topojson-specification';
import { describe, expect, it } from 'vitest';
import { PAST } from './data';
import { BASELINE, byId, COUNTRIES, countryForDiscogsName, DISCOGS_TOTALS, matchCountries, REGION_NAMES, searchCountries } from './index';
import { countryAt, countryForShape, isMainShape } from './shapes';

const topology = JSON.parse(readFileSync(createRequire(import.meta.url).resolve('world-atlas/countries-50m.json'), 'utf8')) as Topology<{ countries: GeometryCollection<{ name: string }> }>;
const shapes = (feature(topology, topology.objects.countries) as FeatureCollection<Geometry, { name: string }>).features;
/** Countries without a land border to any other. Their neighbours are the nearest countries, so those need not point back. */
const ISLANDS = 'AG AU BS BB BH CV KM CU CY DM FJ GD IS JM JP KI MG MV MT MH MU FM NR NZ PW PH KN LC VC WS ST SC SG SB LK TW TO TT TV VU PR GP MQ CW AW BM GL FO RE PF NC'.split(' ');

describe('the countries', () => {
  it('193 members, 2 observers, 2 others and 13 places, all with their own id', () => {
    expect(COUNTRIES).toHaveLength(210); expect(new Set(COUNTRIES.map((c) => c.id)).size).toBe(210); expect(Object.keys(byId)).toHaveLength(210);
    const of = (s: string) => COUNTRIES.filter((c) => c.status === s).map((c) => c.id).sort();
    expect(of('member')).toHaveLength(193); expect(of('observer')).toEqual(['PS', 'VA']); expect(of('other')).toEqual(['TW', 'XK']); expect(of('place')).toEqual('AW BM CW FO GF GL GP HK MQ NC PF PR RE'.split(' '));
    expect(new Set(COUNTRIES.map((c) => c.name)).size).toBe(210);
    for (const c of COUNTRIES) { expect(c.id).toMatch(/^[A-Z]{2}$/); expect(c.official && c.capital && c.aliases.length, c.id).toBeTruthy(); }
  });
  it('are all on the map, with the label point in or near the shape', () => {
    for (const c of COUNTRIES) {
      const own = shapes.filter((f) => countryForShape(f.id, f.properties.name) === c.id && isMainShape(f.id, f.properties.name));
      expect(own.length > 0 || c.dot || countryAt('FR', c.lon, c.lat) === c.id, c.id).toBe(true);
      if (!own.length) { expect(c.shapeId, c.id).toBeNull(); continue; }
      if (c.shapeId) expect(own.some((f) => String(f.id).padStart(3, '0') === c.shapeId), c.id).toBe(true);
      const at: [number, number] = [c.lon, c.lat];
      if (own.some((f) => geoContains(f, at))) continue;
      expect(c.dot, `${c.id} label is outside its shape`).toBe(true);
      let near = Infinity;
      const walk = (x: unknown): void => { if (Array.isArray(x)) { if (typeof x[0] === 'number') near = Math.min(near, geoDistance(x as [number, number], at) * 6371); else x.forEach(walk); } };
      for (const f of own) walk((f.geometry as { coordinates: unknown }).coordinates);
      expect(near, `${c.id} km from its shape`).toBeLessThan(40);
    }
    expect(COUNTRIES.filter((c) => !c.shapeId).map((c) => c.id).sort()).toEqual(['GF', 'GP', 'MQ', 'RE', 'TV', 'XK']);
  });
  it('no shape is claimed wrongly', () => {
    const at = (name: string) => { const f = shapes.find((s) => s.properties.name === name)!; expect(geoBounds(f)).toBeTruthy(); return countryForShape(f.id, name); };
    expect([at('Somaliland'), at('N. Cyprus'), at('Kosovo'), at('Greenland'), at('Puerto Rico'), at('Hong Kong')]).toEqual(['SO', 'CY', 'XK', 'GL', 'PR', 'HK']);
    expect([countryAt('FR', -61.5, 16.2), countryAt('FR', -61, 14.6), countryAt('FR', -53, 4), countryAt('FR', 55.5, -21.1), countryAt('FR', 2.3, 48.9), countryAt('DM', -61.3, 15.4)]).toEqual(['GP', 'MQ', 'GF', 'RE', 'FR', 'DM']);
    expect([at('W. Sahara'), at('Antarctica'), at('Siachen Glacier')]).toEqual([null, null, null]);
  });
});

describe('Discogs names', () => {
  it('every name used is spelled exactly as Discogs spells it, and used once', () => {
    const now = COUNTRIES.flatMap((c) => c.discogs);
    for (const n of [...now, ...PAST.map((p) => p.name), ...REGION_NAMES]) expect(DISCOGS_TOTALS, n).toHaveProperty([n]);
    expect(new Set(now).size).toBe(now.length);
  });
  it('every name Discogs has is a country or a listed region', () => {
    const lost = Object.keys(DISCOGS_TOTALS).filter((n) => !countryForDiscogsName(n) && !REGION_NAMES.includes(n));
    expect(lost).toEqual([]);
    for (const n of REGION_NAMES) expect(countryForDiscogsName(n), n).toBeNull();
  });
  it('only Burundi and Micronesia have no name of their own', () => expect(COUNTRIES.filter((c) => !c.discogs.length).map((c) => c.id)).toEqual(['BI', 'FM']));
  it('goes to the right country', () => {
    const cases: [string, string | null, number?][] = [['US', 'US'], ['Zaire', 'CD'], ['USSR', 'RU'], ['USSR', 'RU', 1975], ['Yugoslavia', 'RS'], ['Yugoslavia', 'RS', 1995], ['German Democratic Republic (GDR)', 'DE'], ['Congo, Republic of the', 'CG'],
      ['Czechoslovakia', 'CZ'], ['South Vietnam', 'VN'], ['Dahomey', 'BJ'], ['Upper Volta', 'BF'], ['Rhodesia', 'ZW'], ['Hong Kong', 'HK'], ['Puerto Rico', 'PR'], ['Reunion', 'RE'], ['Macau', 'CN'], ['Gaza Strip', 'PS'], ['Palestine', 'PS', 1935], ['Netherlands Antilles', 'CW'], ['Europe', null], ['Nowhere', null], ['us', null]];
    for (const [name, id, year] of cases) expect(countryForDiscogsName(name, year), name).toBe(id);
  });
  it('baseline adds up the current names', () => {
    expect(BASELINE.PA).toBe(12406); expect(BASELINE.TV).toBe(1); expect(BASELINE.FM).toBe(0);
    expect(BASELINE.CN).toBe(33175 + 51); expect(BASELINE.HK).toBe(26797); expect(Object.keys(BASELINE)).toHaveLength(210);
  });
});

describe('history', () => {
  it('has sane years and sharing', () => {
    for (const c of COUNTRIES) for (const h of c.historical) {
      expect(h.from, `${c.id} ${h.name}`).toBeLessThan(h.to); expect(h.to).toBeLessThanOrEqual(2010); expect(h.to).toBeGreaterThan(1900);
      const others = COUNTRIES.filter((o) => o !== c && (o.historical.some((x) => x.name === h.name) || o.discogs.includes(h.name)));
      expect(h.shared, `${c.id} ${h.name}`).toBe(others.length > 0);
    }
  });
  it('covers the states that split', () => {
    const had = (name: string) => COUNTRIES.filter((c) => c.historical.some((h) => h.name === name)).map((c) => c.id).sort().join(' ');
    expect(had('USSR')).toBe('AM AZ BY EE GE KG KZ LT LV MD RU TJ TM UA UZ');
    expect(had('Yugoslavia')).toBe('BA HR ME MK RS SI XK'); expect(had('Czechoslovakia')).toBe('CZ SK');
    expect(had('Serbia and Montenegro')).toBe('ME RS XK'); expect(had('Korea (pre-1945)')).toBe('KP KR'); expect(had('Indochina')).toBe('KH LA VN'); expect(had('Italian East Africa')).toBe('ER ET SO');
  });
});

describe('neighbours', () => {
  it('are real, and land borders go both ways', () => {
    for (const c of COUNTRIES) {
      expect(new Set(c.neighbors).size, c.id).toBe(c.neighbors.length); expect(c.neighbors).not.toContain(c.id); expect(c.neighbors.length, c.id).toBeGreaterThan(0);
      for (const n of c.neighbors) { expect(byId, `${c.id} ${n}`).toHaveProperty(n); if (!ISLANDS.includes(c.id)) expect(byId[n].neighbors, `${c.id} ${n}`).toContain(c.id); }
      if (ISLANDS.includes(c.id)) expect(c.neighbors.length, c.id).toBeLessThanOrEqual(3);
    }
  });
});

describe('search', () => {
  it('finds every country by name, id, official name, alias, Discogs name and older name', () => {
    for (const c of COUNTRIES) {
      expect(searchCountries(c.name)[0].id, c.name).toBe(c.id); expect(searchCountries(c.name.toLowerCase())[0].id).toBe(c.id); expect(searchCountries(c.id).map((x) => x.id), c.id).toContain(c.id);
      for (const w of [c.official, ...c.aliases, ...c.discogs, ...c.historical.map((h) => h.name)]) expect(searchCountries(w).slice(0, 15).map((x) => x.id), `${c.id}: ${w}`).toContain(c.id);
    }
  });
  const first = (q: string) => searchCountries(q)[0]?.id;
  it('knows older names, other spellings and territories', () => {
    for (const [q, id] of [['zaire', 'CD'], ['Ceylon', 'LK'], ['burma', 'MM'], ['ussr', 'RU'], ['persia', 'IR'], ['cote divoire', 'CI'], ['CÔTE D’IVOIRE', 'CI'], ['usa', 'US'], ['uk', 'GB'], ['england', 'GB'], ['turkiye', 'TR'], ['日本', 'JP'], ['st lucia', 'LC'], ['puerto rico', 'PR'], ['tahiti', 'PF'], ['korea', 'KR'], ['trinidad & tobago', 'TT'], ['curacao', 'CW']]) expect(first(q), q).toBe(id);
    expect(matchCountries('zaire')[0]).toMatchObject({ via: 'Zaire', kind: 'past' });
  });
  it('puts the start of a name before the middle of one', () => {
    expect(first('niger')).toBe('NE'); expect(first('nige')).toBe('NE'); expect(first('guinea')).toBe('GN'); expect(first('oman')).toBe('OM'); expect(first('mali')).toBe('ML'); expect(first('dominica')).toBe('DM'); expect(first('pan')).toBe('PA');
    const ids = searchCountries('land').map((c) => c.id); expect(ids).toContain('FI');
  });
  it('forgives small slips but does not guess wildly', () => {
    for (const [q, id] of [['panma', 'PA'], ['etiopia', 'ET'], ['brasil', 'BR'], ['holand', 'NL'], ['argentna', 'AR'], ['phillipines', 'PH'], ['kazakstan', 'KZ'], ['moroco', 'MA'], ['jamacia', 'JM']]) expect(first(q), q).toBe(id);
    for (const q of ['', '   ', 'xyzzy', 'qqqq', '!!']) expect(searchCountries(q), q).toEqual([]);
  });
});
