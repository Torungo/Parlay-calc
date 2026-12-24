import { describe, expect, it } from 'vitest';
import { GENRES } from '../../shared/types';
import { character, choose, named, placeOf, readable, target, toRec, unwanted } from './select';
import { namesIn, songKey, Songs, songsOf, type Songlike } from './songs';

let next = 1;
const rec = (artist: string, title: string, o: Partial<Songlike> = {}): Songlike => ({ id: next++, title, artist, single: true, ...o });
const left = (...l: Songlike[]) => { const s = new Songs(); return l.filter((c) => s.take(c)).map((c) => `${c.artist}: ${c.title}`); };

describe('the same song', () => {
  it('is found under every way of writing it', () => {
    for (const t of ['Tema Del Festival', 'TEMA DEL FESTIVAL', 'Téma del Festival!', 'Tema Del Festival (Remastered 2015)', 'Tema Del Festival (Stereo)', 'Tema Del Festival [Reissue]', 'Tema Del Festival (Remix)', 'Tema Del Festival (En Vivo)', 'Tema Del Festival EP', 'The Tema Del Festival']) expect(songKey(t), t).toBe('temadelfestival');
    expect(songKey('Éxitos (Vol. 1)')).not.toBe(songKey('Éxitos (Vol. 2)')); expect(songKey('Suite (Part 1)')).not.toBe(songKey('Suite (Part 2)'));
    for (const t of ['Soul Power', 'Soul Power (Part 1)', 'Soul Power Pts. 1 & 2', 'Soul Power Parts I And II', 'Soul Power (Instrumental)', 'Soul Power feat. Someone', 'Soulpower']) expect(songKey(t, true), t).toBe('soulpower');
    expect(songKey('La Murga')).toBe(songKey('Murga')); expect(songKey('Oh La La')).toBe('ohlala');
    for (const t of ['Untitled', '(Instrumental)', 'Version', 'Allegro', 'Side A']) expect(songKey(t), t).toBeNull();
    expect(songKey('東京ブルース')).toBe('東京ブルース'); expect(songKey('እንዳይመስልሽ')).not.toBeNull();
  });
  it('is found on either side of a single, and in either alphabet', () => {
    expect(songsOf('Carmen / Old Buzzard')).toEqual(['carmenoldbuzzard', 'carmen', 'oldbuzzard']);
    expect(songsOf('真赤な太陽 = Makka Na Taiyo')).toContain('makkanataiyo'); expect(namesIn('美空ひばり = Hibari Misora')).toContain('hibari misora');
  });
  it('needs the same artist, alone or in company', () => {
    expect(namesIn('Los Silvertones Y Carlos Martinez (2)')).toEqual(['silvertones y carlos martinez', 'silvertones', 'carlos martinez']);
    expect(namesIn('Pérez Prado Y Su Orquesta')).toEqual(['perez prado y su orquesta', 'perez prado']); // everyone had an orchestra
  });
});
describe('the collection', () => {
  it('has every song once, whatever it was released on', () => {
    expect(left(rec('Los Silvertones', 'Carmen / Old Buzzard'), rec('Los Silvertones', 'Carmen / Old Buzzard'), rec('Los Silvertones', 'Carmen / Nueva York'), rec('Silvertones*', 'CARMEN'), rec('Los Silvertones Y Carlos Martinez', 'Carmen (Remastered)'))).toHaveLength(1);
    expect(left(rec('Maximo Rodriguez', 'La Murga', { master: 7 }), rec('Maximo Rodriguez Y Sus Estrellas', 'La Murga De Panama', { master: 7 }))).toHaveLength(1); // one record, two titles
  });
  it('looks at the songs on an album too', () => {
    const lp = rec('Los Silvertones', 'Lo Mejor', { single: false, tracks: ['Tamborito Swing', 'Old Buzzard', 'Intro'] });
    expect(left(rec('Los Silvertones', 'Carmen / Old Buzzard'), lp)).toHaveLength(1); expect(left(lp, rec('Los Silvertones', 'Carmen / Old Buzzard'))).toHaveLength(1);
    expect(left(lp, rec('Los Silvertones', 'Otro Disco', { single: false, tracks: ['Intro', 'Cumbia Nueva'] }))).toHaveLength(2); // an intro is not a song
    expect(left(lp, rec('Bush Y Sus Magnificos', 'Old Buzzard'))).toHaveLength(2); // somebody else plays it
  });
  it('sees through other spellings', () => {
    expect(left(rec('Mulatu Astatke', 'Yekermo Sew'), rec('Mulatu Astatqé', 'Yekermo Saw'), rec('Mulatu Astatke', 'Yekermo Saw'))).toHaveLength(1);
    expect(left(rec('Fela Kuti', 'Shakara'), rec("Fela Ransome Kuti & The Africa '70", 'Shakara (Oloje)'), rec("Fela Ransome-Kuti And The Africa '70", 'Shakara / Lady'))).toHaveLength(1);
    expect(left(rec('Ghetto Blaster', 'Preacher Man'), rec('Ghettoblaster', 'Preacherman'))).toHaveLength(1);
  });
  it('does not take different songs for one', () => {
    expect(left(rec('Band', 'Cumbia Tropical Vol. 1'), rec('Band', 'Cumbia Tropical Vol. 2'), rec('Band', 'Cumbia Tropical 1978'))).toHaveLength(3);
    expect(left(rec('Band', 'Te Quiero'), rec('Band', 'Te Quiere'), rec('Band', 'Mi Amor'), rec('Band', 'Mi Amar'))).toHaveLength(4); // short ones have to be equal
    expect(left(rec('The Beatles', 'Something'), rec('The Beatles Revival Band', 'Something'))).toHaveLength(2);
    expect(left(rec('Willie Colón', 'La Murga'), rec('Papi Brandao', 'La Murga'), rec('A', 'Untitled'), rec('A', 'Untitled'))).toHaveLength(4);
  });
});

type Row = Parameters<typeof choose>[0][number];
const row = (id: number, o: Partial<Row> = {}): Row => ({ id, a: `Band ${id}`, as: [`Band ${id}`], t: `Song ${id}`, y: 1974, c: 'Panama', g: 1, vs: 1, hn: [1, 1], w: 5 - id / 1000, v: [['abcdefghijk', 'x']], ...o });
describe('choosing', () => {
  it('mixes genres and years, the best first', () => {
    const rows = [...Array.from({ length: 200 }, (_, i) => row(i + 1)), ...Array.from({ length: 20 }, (_, i) => row(1000 + i, { g: 4, y: 1966, w: 3 }))], { chosen } = choose(rows, 60, new Songs());
    expect(chosen).toHaveLength(60); expect(chosen[0].id).toBe(1); expect(chosen.filter((r) => r.g === 4).length).toBeGreaterThan(5);
  });
  it('does not fill a crate with one artist, or with records nobody has a picture of', () => {
    expect(choose(Array.from({ length: 300 }, (_, i) => row(i, { a: 'One', as: ['One'] })), 200, new Songs()).chosen.length).toBeLessThan(6);
    const some = choose([...Array.from({ length: 900 }, (_, i) => row(i, { v: undefined, w: 9 })), ...Array.from({ length: 300 }, (_, i) => row(1000 + i))], 600, new Songs()).chosen;
    expect(some.filter((r) => !r.v).length).toBe(105); expect(some.filter((r) => r.v).length).toBe(300);
  });
  it('gives every country a size that fits', () => { expect(target(12)).toBe(12); expect(target(900)).toBeGreaterThan(600); expect(target(4e6)).toBe(2400); });
  it('knows where a record from a state that is gone was made', () => {
    expect(placeOf(row(1, { c: 'Yugoslavia', l: 'Jugoton' }))).toEqual({ country: 'HR', place: 'Yugoslavia' }); expect(placeOf(row(1, { c: 'Czechoslovakia', l: 'Opus' }))).toEqual({ country: 'SK', place: 'Czechoslovakia' });
    expect(placeOf(row(1, { c: 'Zaire' }))).toEqual({ country: 'CD', place: 'Zaire' }); expect(placeOf(row(1, { c: 'USSR', l: 'Мелодия' }))).toEqual({ country: 'RU', place: 'Soviet Union' });
    expect(placeOf(row(1))).toEqual({ country: 'PA', place: null }); expect(placeOf(row(1, { c: 'Europe' }))).toBeNull();
  });
  it('names the places that belong to a state, and gives Puerto Rico its own', () => {
    expect(placeOf(row(1, { c: 'Puerto Rico' }))).toEqual({ country: 'PR', place: null }); expect(placeOf(row(1, { c: 'Virgin Islands' }))).toEqual({ country: 'US', place: 'Virgin Islands' }); expect(placeOf(row(1, { c: 'Congo, Democratic Republic of the' }))).toEqual({ country: 'CD', place: null });
  });
  it('writes names that can be read and fit', () => {
    expect(readable('رق الحبيب = Raqa Lhabib')).toBe('Raqa Lhabib'); expect(readable('ブルー・ライト・ヨコハマ = Blue Light Yokohama / 明日より永遠に = Asuyori Towani')).toBe('Blue Light Yokohama / Asuyori Towani');
    expect(readable('摩天楼のヒロイン')).toBe('摩天楼のヒロイン'); expect(readable('Mutudi Ua Ufolo = Viuva Da Liberdade')).toBe('Mutudi Ua Ufolo'); expect(readable('E=mc2')).toBe('E=mc2');
    expect(named({ a: 'Fela Kuti And Roy Ayers', as: ['Fela Kuti', 'Roy Ayers'] })).toEqual({ artist: 'Fela Kuti And Roy Ayers', by: null });
    expect(named({ a: 'Los Exagerados, Carlos "Salsa" Zulueta, Jose "Chombo" Silva, Rafael Labasta', as: ['Los Exagerados', 'Carlos "Salsa" Zulueta', 'Jose "Chombo" Silva', 'Rafael Labasta'] })).toEqual({ artist: 'Los Exagerados and others', by: 'Los Exagerados' });
    expect(named({ a: 'Getz, Gilberto & Jobim', as: ['Getz', 'Gilberto', 'Jobim'] })).toEqual({ artist: 'Getz, Gilberto & Jobim', by: 'Getz' });
    expect(toRec(row(1, { t: `${'Concerto '.repeat(20)}` }), 'PA', null).title.length).toBeLessThan(112);
  });
  it('leaves out what nobody should have to see', () => {
    expect(unwanted(row(1, { a: 'Adolf Hitler', t: 'x' }), 'LI')).toBe(true); expect(unwanted(row(1, { a: 'Endstufe' }), 'DE')).toBe(true); expect(unwanted(row(1, { a: 'Tokyo Blade', t: 'No Remorse' }), 'DE')).toBe(false);
    expect(unwanted(row(1, { t: 'Folklore Du Niger' }), 'FR')).toBe(false); expect(unwanted(row(1, { a: 'Boris Gardiner', t: 'Every Nigger Is A Star' }), 'JM')).toBe(false); expect(unwanted(row(1, { a: 'Romano Mussolini' }), 'IT')).toBe(false);
  });
  it('gives a country the color of its music', () => {
    const world = [10, 10, 10, 40, 5, 20, 5, 5, 30, 40, 5, 10, 2, 2, 2, 0], of = (o: Record<number, number>) => character(Array.from({ length: 16 }, (_, i) => (o[i] ?? 1) * 10), world)!;
    expect(of({ 4: 90 })).toBe(GENRES[4].hue); expect(of({ 2: 90 })).toBe(GENRES[2].hue); expect(character(new Array<number>(16).fill(0), world)).toBeNull();
  });
  it('writes only what is known', () => expect(toRec(row(5, { y: undefined, v: undefined }), 'PA', null)).toMatchObject({ year: null, video: null, spare: null, label: null, catno: null, kind: null }));
});
