import { describe, expect, it } from 'vitest';
import type { RawCard } from './discogs';
import { rarity } from './rarity';
import { pickCards, rngFrom } from './sample';
import { namesIn, sameSong, songKey, Songs, songsOf, withoutRepeats } from './songs';

let next = 1;
const rec = (artist: string, title: string, o: Partial<RawCard> = {}): RawCard => ({
  id: next++, title, artist, rawArtist: artist, masterId: null, year: 1974, country: 'Panama', countryId: 'PA', genres: ['Latin'], formats: ['Vinyl', '7"'], label: null, catno: null, thumb: 't', cover: 'c', rarity: rarity(12, 3), ...o,
});
const left = (...cards: RawCard[]) => withoutRepeats(cards.map((card) => ({ card }))).map((c) => `${c.card.artist}: ${c.card.title}`);

describe('the same song', () => {
  it('is found under every way of writing it', () => {
    for (const t of ['Tema Del Festival', 'TEMA DEL FESTIVAL', 'Téma del Festival!', 'Tema Del Festival (Remastered 2015)', 'Tema Del Festival (Stereo)', 'Tema Del Festival [Reissue]', 'Tema Del Festival (Remix)', 'Tema Del Festival (En Vivo)', 'Tema Del Festival EP', 'The Tema Del Festival']) expect(songKey(t), t).toBe('temadelfestival');
    expect(songKey('Éxitos (Vol. 1)')).not.toBe(songKey('Éxitos (Vol. 2)')); expect(songKey('Suite (Part 1)')).not.toBe(songKey('Suite (Part 2)'));
    for (const t of ['Soul Power', 'Soul Power (Part 1)', 'Soul Power Pt. 1 & Pt. 2', 'Soul Power Parts I And II', 'Soul Power (Instrumental)', 'Soul Power feat. Someone', 'Soulpower']) expect(songKey(t.replace('Pt. 1 & Pt. 2', 'Pts. 1 & 2'), { single: true }), t).toBe('soulpower');
    expect(songKey('La Murga')).toBe(songKey('Murga')); expect(songKey('Oh La La')).toBe('ohlala');
    expect(songKey('Untitled')).toBeNull(); expect(songKey('(Instrumental)')).toBeNull();
    expect(songKey('東京ブルース')).toBe('東京ブルース'); expect(songKey('እንዳይመስልሽ')).not.toBeNull();
  });
  it('is found on either side of a single', () => expect(songsOf('Carmen / Old Buzzard')).toEqual(['carmenoldbuzzard', 'carmen', 'oldbuzzard']));
  it('is found in either alphabet', () => { expect(songsOf('真赤な太陽 = Makka Na Taiyo')).toContain('makkanataiyo'); expect(songsOf('真赤な太陽 = Makka Na Taiyo')).toContain(songsOf('真赤な太陽')[0]); expect(namesIn('美空ひばり = Hibari Misora')).toContain('hibari misora'); });
  it('needs the same artist, alone or in company', () => {
    expect(namesIn('Los Silvertones Y Carlos Martinez (2)')).toEqual(['silvertones y carlos martinez', 'silvertones', 'carlos martinez']);
    expect(namesIn('Pérez Prado Y Su Orquesta')).toEqual(['perez prado y su orquesta', 'perez prado']); // everyone had an orchestra
    expect(sameSong({ artist: 'The Exciters', title: 'Let Me Do My Thing' }, { artist: 'Exciters*', title: 'Let me do my thing (Mono)' })).toBe(true);
    expect(sameSong({ artist: 'The Exciters', title: 'Let Me Do My Thing' }, { artist: 'The Exciters', title: 'Let Me Do My Thing (Instrumental)' })).toBe(false); // worth keeping both
    expect(sameSong({ artist: 'A', title: 'Untitled' }, { artist: 'A', title: 'Untitled' })).toBe(false);
  });
});

describe('a crate', () => {
  it('has every song once, whatever it was released on', () => {
    expect(left(rec('Los Silvertones', 'Carmen / Old Buzzard'), rec('Los Silvertones', 'Carmen / Old Buzzard'), rec('Los Silvertones', 'Carmen / Nueva York'), rec('Silvertones*', 'CARMEN'), rec('Los Silvertones Y Carlos Martinez', 'Carmen (Remastered)'))).toHaveLength(1);
    expect(left(rec('Maximo Rodriguez', 'La Murga', { masterId: 7 }), rec('Maximo Rodriguez Y Sus Estrellas', 'La Murga De Panama', { masterId: 7 }))).toHaveLength(1); // one master, two titles
    expect(left(rec('Various', 'Panama!'), rec('Various', 'Panama! (2009 Reissue)'), rec('Various', 'Panama! 2'))).toHaveLength(2);
  });
  it('sees through other spellings', () => {
    expect(left(rec('Mulatu Astatke', 'Yekermo Sew'), rec('Mulatu Astatqé', 'Yekermo Saw'), rec('Mulatu Astatke', 'Yekermo Saw'))).toHaveLength(1);
    expect(left(rec('Fela Kuti', 'Shakara'), rec("Fela Ransome Kuti & The Africa '70", 'Shakara (Oloje)'), rec("Fela Ransome-Kuti And The Africa '70", 'Shakara / Lady'))).toHaveLength(1);
    expect(left(rec('Ghetto Blaster', 'Preacher Man'), rec('Ghettoblaster', 'Preacherman'))).toHaveLength(1);
  });
  it('does not take different songs for one', () => {
    expect(left(rec('Band', 'Cumbia Tropical Vol. 1'), rec('Band', 'Cumbia Tropical Vol. 2'), rec('Band', 'Cumbia Tropical 1978'))).toHaveLength(3);
    expect(left(rec('Band', 'Te Quiero'), rec('Band', 'Te Quiere'), rec('Band', 'Mi Amor'), rec('Band', 'Mi Amar'))).toHaveLength(4); // short ones have to be equal
    expect(left(rec('Band', 'History (Part 1)', { formats: ['Vinyl', 'LP'] }), rec('Band', 'History (Part 2)', { formats: ['Vinyl', 'LP'] }))).toHaveLength(2); // two albums
    expect(left(rec('Various', 'Musica Folklorica Nacional'), rec('Various', 'Musica Folklorica National'))).toHaveLength(2); // nobody in particular: to the letter
    expect(left(rec('The Beatles', 'Something'), rec('The Beatles Revival Band', 'Something'))).toHaveLength(2);
  });
  it('is quick enough to do on every dig', () => {
    const pool = Array.from({ length: 900 }, (_, i) => ({ card: rec(i % 3 ? `Orquesta Numero ${i % 40}` : 'Various', `Una Cancion Bastante Larga Numero ${i % 500} / Otra Cancion Con Nombre Largo ${i}`) })), t = performance.now();
    withoutRepeats(pool); expect(performance.now() - t).toBeLessThan(400);
  });
  it('keeps the same title by somebody else', () => {
    expect(left(rec('Willie Colón', 'La Murga'), rec('Papi Brandao', 'La Murga'))).toHaveLength(2);
    expect(left(rec('Xavier Cugat Y Su Orquesta', 'Siboney'), rec('Pérez Prado Y Su Orquesta', 'Siboney'))).toHaveLength(2);
    expect(left(rec('A', 'Untitled'), rec('A', 'Untitled'))).toHaveLength(2); // different records without a name
  });
  it('shows the copy with a cover, then the oldest', () => {
    const [kept] = withoutRepeats([rec('X', 'Song', { year: 1970, cover: null }), rec('X', 'Song', { year: 1999 }), rec('X', 'Song', { year: 1975 })].map((card) => ({ card })));
    expect(kept.card.year).toBe(1975);
  });
  it('is never filled up with repeats', () => {
    const pool = Array.from({ length: 200 }, (_, i) => ({ card: rec('Band', `Song ${i % 25}`), weight: 1 }));
    expect(pickCards(pool, 60, 0, rngFrom('a'))).toHaveLength(25);
  });
  it('deals new songs first and starts over only when there are none left', () => {
    const pool = Array.from({ length: 90 }, (_, i) => ({ card: rec('Band', `Song ${i}`), weight: 1 })), dealt = new Songs();
    const deal = (n: string) => { const c = pickCards(pool, 60, 0, rngFrom(n), dealt); c.forEach((x) => dealt.add(x)); return c.map((x) => x.id); };
    const a = deal('1'), b = deal('2'), c = deal('3');
    expect(a).toHaveLength(60); expect(b).toHaveLength(30); expect(b.some((x) => a.includes(x))).toBe(false); expect(c).toHaveLength(60);
  });
});
