// @vitest-environment node
import { mkdtempSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { beforeAll, describe, expect, it } from 'vitest';
import type { Track, Video } from '../../shared/types';
import { matchVideos } from './match';
import { rarity } from './rarity';
import { parseYouTubeId } from './youtube';

let d: typeof import('./discogs'), img: typeof import('./images'), a: typeof import('./artists'), cfg: typeof import('./config');
beforeAll(async () => {
  process.env.WORLD_CRATE_DATA = mkdtempSync(join(tmpdir(), 'wc-'));
  d = await import('./discogs'); img = await import('./images'); a = await import('./artists'); cfg = await import('./config');
});

describe('rarity', () => {
  it('has the documented fixed points', () => {
    expect([0, 1, 10, 100, 1000, 20_000, 9e9].map((h) => rarity(h, 0).score)).toEqual([100, 93, 76, 53, 30, 0, 0]);
    expect([0, 10, 11, 75, 76, 400, 401, 2500, 2501].map((h) => rarity(h, 0).tier)).toEqual(['ghost', 'ghost', 'rare', 'rare', 'uncommon', 'uncommon', 'known', 'known', 'common']);
  });
  it('never rises with more owners, and demand adds at most 5', () => {
    for (const want of [0, 50, 5000]) for (let h = 1; h < 3000; h++) expect(rarity(h, want).score).toBeLessThanOrEqual(rarity(h - 1, want).score);
    expect(rarity(100, 1e9).score - rarity(100, 0).score).toBe(5);
    expect(rarity(NaN, -3)).toMatchObject({ have: 0, want: 0, score: 100 });
  });
});

describe('search results', () => {
  const ok = { id: 7, title: 'Mulatu Astatke (2) & The Band* - Yekermo - Sew', country: 'Ethiopia', year: '1972', genre: ['Jazz'], style: ['Ethio-jazz'], format: ['Vinyl', 'LP', 'LP'], label: ['Amha (3)', 'x'], catno: 'none', thumb: 'https://i.discogs.com/a/b.jpg', cover_image: 'https://st.discogs.com/x/spacer.gif', community: { have: 3, want: 40 }, master_id: 0 };
  it('splits at the first " - " and cleans names for display only', () => {
    const c = d.parseSearchResult(ok)!;
    expect(c).toMatchObject({ artist: 'Mulatu Astatke & The Band', title: 'Yekermo - Sew', rawArtist: 'Mulatu Astatke (2) & The Band*', year: 1972, formats: ['Vinyl', 'LP'], catno: null, masterId: null, countryId: 'ET' });
    expect(c.thumb).toBe('/api/img?u=https%3A%2F%2Fi.discogs.com%2Fa%2Fb.jpg'); expect(c.cover).toBe(c.thumb);
    expect(d.toCard(c)).not.toHaveProperty('rawArtist');
  });
  it('keeps names that only look like they need cleaning', () => {
    expect(d.cleanName('N*E*R*D')).toBe('N*E*R*D'); expect(d.cleanName('*NSYNC')).toBe('*NSYNC'); expect(d.cleanName('Sunn O)))')).toBe('Sunn O)))');
    expect(d.cleanName('Los Panchos (4), Eydie* (2)')).toBe('Los Panchos, Eydie');
  });
  it('survives missing and odd data without inventing any', () => {
    expect(d.parseSearchResult({ id: 1, title: 'No dash', country: 'Panama' })).toMatchObject({ artist: 'Unknown artist', title: 'No dash', year: null, label: null, catno: null, thumb: null, cover: null, genres: [], rarity: { have: 0 } });
    for (const bad of [null, 5, 'x', {}, { id: 1 }, { id: 1, title: 'a - b' }, { id: 0, title: 'a - b', country: 'US' }]) expect(d.parseSearchResult(bad)).toBeNull();
    expect([0, '0', '197?', '1973-05-00', 1973, 'x', undefined].map(d.parseYear)).toEqual([null, null, null, 1973, 1973, null, null]);
  });
});

describe('releases', () => {
  it('flattens sub tracks, keeps headings, and gives stable keys', () => {
    const r = d.parseRelease({
      id: 9, title: 'LP', artists: [{ name: 'One (2)', anv: '', join: 'Feat.' }, { name: 'Two', anv: 'II', join: '' }], country: 'Zaire', year: 1975, genres: ['Jazz'], styles: [], community: { have: 12, want: 1 },
      tracklist: [{ type_: 'heading', title: 'Side one', position: '' }, { type_: 'track', title: 'Song', position: 'A1', duration: '3:00', artists: [{ name: 'Guest (5)' }], extraartists: [{ name: 'Z', role: 'Drums' }] }, { type_: 'index', title: 'Suite', position: 'B', sub_tracks: [{ type_: 'track', title: 'I', position: 'B1' }, { type_: 'track', title: 'II', position: 'B2' }] }],
      images: [{ type: 'secondary', uri: 'https://i.discogs.com/2.jpg', width: 5, height: 6 }, { type: 'primary', uri: 'https://i.discogs.com/1.jpg', width: 5, height: 6 }], labels: [{ name: 'L (2)', catno: 'none' }], formats: [{ name: 'Vinyl', text: 'Red Marbled, Blue Labels', descriptions: ['LP'] }],
      extraartists: [{ name: 'Eng', role: 'Engineer', tracks: 'A1 to A2' }], videos: [{ uri: 'https://www.youtube.com/watch?v=aaaaaaaaaaa', title: 'One - Song', duration: 183 }, { uri: 'https://vimeo.com/1', title: 'x' }],
    }, [{ trackKey: '3', video: { youtubeId: 'bbbbbbbbbbb', title: 'Pasted link', seconds: null } }])!;
    expect(r.artist).toBe('One Feat. II'); expect(r.country).toBe('Zaire'); expect(r.countryId).toBe('CD');
    expect(r.tracks.map((t) => [t.key, t.title, t.heading])).toEqual([['0', 'Side one', true], ['1', 'Song', false], ['2', 'Suite', true], ['3', 'I', false], ['4', 'II', false]]);
    expect(r.tracks[1]).toMatchObject({ artist: 'Guest', credits: [{ name: 'Z', role: 'Drums' }] });
    expect(r.images[0].url).toContain('1.jpg'); expect(r.cover).toBe(r.images[0].url); expect(r.vinyl).toBe('Red Marbled'); expect(r.labels).toEqual([{ name: 'L', catno: null }]);
    expect(r.credits[0].role).toBe('Engineer (A1 to A2)'); expect(r.videos).toHaveLength(1);
    expect(r.trackVideos).toMatchObject({ 1: { source: 'discogs' }, 3: { source: 'pasted' } });
  });
  it('survives an almost empty release', () => {
    expect(d.parseRelease({ id: 4 }, [])).toMatchObject({ tracks: [], videos: [], images: [], cover: null, year: null, vinyl: null, notes: null });
    expect(d.parseRelease({ message: 'x' }, [])).toBeNull();
  });
  it('reads disc colors only', () => {
    const v = (text: string, name = 'Vinyl') => d.vinylColor([{ name, text }]);
    expect(v('Clear, 180g')).toBe('Clear'); expect(v('Black/White Splatter')).toBe('Black White Splatter'); expect(v('Orange Translucent')).toBe('Orange Translucent');
    expect(v('Green Labels')).toBeNull(); expect(v('Gatefold')).toBeNull(); expect(v('Red', 'CD')).toBeNull(); expect(v('Red sleeve, Blue')).toBe('Blue');
  });
});

describe('matching videos to tracks', () => {
  const t = (key: string, title: string, duration: string | null = null): Track => ({ key, position: `A${Number(key) + 1}`, title, duration, artist: null, credits: [], heading: false });
  const v = (title: string, seconds: number | null = null): Video => ({ youtubeId: title.padEnd(11, '_').slice(0, 11), title, seconds });
  const run = (tracks: Track[], ...videos: Video[]) => Object.fromEntries(Object.entries(matchVideos(tracks, videos, 'Mulatu Astatke', 'Ethiopian Modern Instrumentals Hits')).map(([k, x]) => [k, x.title]));
  const tracks = [t('0', 'Yèkèrmo Sèw', '4:15'), t('1', 'Metché Dershé', '3:50'), t('2', 'Love', '3:00')];
  it.each([['Mulatu Astatke - Yekermo Sew', '0'], ['Yekermo Sew (A Man of Experience)', '0'], ['Mulatu Astatke ‎– Yèkèrmo Sèw (1969) HQ vinyl', '0'], ['A2. Metche Dershe', '1'], ['Mulatu Astatke "Love"', '2'], ['MULATU ASTATKE Metché Dershé official audio', '1']])('%s', (title, key) => { expect(run(tracks, v(title))).toEqual({ [key]: title }); });
  it.each(['Mulatu Astatke - Yekermo Sew (Live)', 'Yekermo Sew remix', 'Mulatu Astatke interview', 'All My Love', 'Love Supreme', 'Someone Else plays Yekermo Sew', 'Mulatu Astatke', ''])('leaves "%s" alone', (title) => { expect(run(tracks, v(title))).toEqual({}); });
  it('rejects a length that cannot be the track', () => { expect(run(tracks, v('Mulatu Astatke - Yekermo Sew', 2400))).toEqual({}); expect(run(tracks, v('Mulatu Astatke - Yekermo Sew', 258))).toEqual({ 0: 'Mulatu Astatke - Yekermo Sew' }); });
  it('keeps versions apart', () => {
    const two = [t('0', 'Song Of Rain'), t('1', 'Song Of Rain (Instrumental)')];
    expect(run(two, v('Song Of Rain (Instrumental)'), v('Mulatu Astatke - Song Of Rain'))).toEqual({ 0: 'Mulatu Astatke - Song Of Rain', 1: 'Song Of Rain (Instrumental)' });
  });
  it('does not guess between two tracks with one title', () => {
    expect(run([t('0', 'Theme'), t('1', 'Theme')], v('Mulatu Astatke - Theme'))).toEqual({});
    expect(run([t('0', 'Theme', '1:00'), t('1', 'Theme', '1:30')], v('Mulatu Astatke - Theme', 91))).toEqual({ 1: 'Mulatu Astatke - Theme' });
  });
  it('gives a full album video to the whole record', () => { expect(run(tracks, v('Mulatu Astatke - Ethiopian Modern Instrumentals Hits (Full Album)'))).toEqual({ '*': 'Mulatu Astatke - Ethiopian Modern Instrumentals Hits (Full Album)' }); });
});

describe('YouTube addresses', () => {
  const id = 'dQw4w9WgXcQ';
  it.each([id, `https://www.youtube.com/watch?v=${id}`, `http://youtube.com/watch?list=PL1&v=${id}&t=42s`, `https://youtu.be/${id}?si=abc`, `youtu.be/${id}`, `https://m.youtube.com/watch?v=${id}`, `https://music.youtube.com/watch?v=${id}&feature=share`, `https://www.youtube.com/shorts/${id}`, `https://www.youtube.com/embed/${id}?rel=0`, `https://www.youtube-nocookie.com/embed/${id}`, `https://www.youtube.com/live/${id}`, `  www.youtube.com/watch?v=${id}  `, `//www.youtube.com/v/${id}`])('%s', (s) => { expect(parseYouTubeId(s)).toBe(id); });
  it.each(['', 'hello world', 'https://vimeo.com/123', `https://evil.com/watch?v=${id}`, `https://youtube.com.evil.com/watch?v=${id}`, 'https://www.youtube.com/playlist?list=PL123', 'https://www.youtube.com/@someone', 'https://youtu.be/short', 'javascript:alert(1)'])('refuses "%s"', (s) => { expect(parseYouTubeId(s)).toBeNull(); });
});

describe('image addresses', () => {
  it('allows only the two Discogs image hosts over https', () => {
    expect(img.imagePath('https://i.discogs.com/x/y.jpeg')).toBe('/api/img?u=https%3A%2F%2Fi.discogs.com%2Fx%2Fy.jpeg'); expect(img.imagePath('https://img.discogs.com/x.jpg')).not.toBeNull();
    for (const bad of ['', null, 5, 'http://i.discogs.com/x.jpg', 'https://i.discogs.com.evil.com/x', 'https://evil.com/?i.discogs.com', 'https://user:pw@i.discogs.com/x', 'https://i.discogs.com:8443/x', 'file:///etc/passwd', 'https://127.0.0.1/x', 'https://i.discogs.com/images/spacer.gif', 'https://st.discogs.com/a/images/spacer.gif', '//i.discogs.com/x'])
      expect(img.imagePath(bad)).toBeNull();
  });
});

describe('artist checks', () => {
  const who = { name: 'John Smith (3)', variations: ['J. Smith'] };
  it('accepts the artist, alone or among others', () => { for (const ok of ['John Smith (3)', 'JOHN SMITH (3)', 'John Smith (3), Bob', 'Bob & John Smith (3)', 'Bob Feat. John Smith (3)', 'J. Smith*']) expect(a.belongsTo(ok, who), ok).toBe(true); });
  it('refuses namesakes and longer names', () => {
    for (const no of ['John Smith', 'John Smith (4)', 'John Smith (31)', 'Various', 'J. Smith', 'Big John Smith (3)', '']) expect(a.belongsTo(no, who), no).toBe(false);
    expect(a.belongsTo('Fruko Y Sus Tesos', { name: 'Fruko', variations: [] })).toBe(false); expect(a.belongsTo('Fruko (2)', { name: 'Fruko', variations: [] })).toBe(false);
  });
  it('finds the Discogs link and a Latin name', () => {
    expect(a.discogsLink({ relations: [{ type: 'wikidata', url: { resource: 'x' } }, { type: 'discogs', url: { resource: 'https://www.discogs.com/artist/90559' } }] })).toBe(90559);
    expect(a.discogsLink({ relations: [{ type: 'discogs', url: { resource: 'https://www.discogs.com/label/5' } }] })).toBeNull(); expect(a.discogsLink({})).toBeNull();
    const p = a.readArtists({ count: 2, artists: [{ id: '7e570000-0000-4000-8000-000000000001', name: 'ሙላቱ አስታጥቄ', aliases: [{ name: 'Мулату' }, { name: 'Mulatu Astatke', primary: true }], 'life-span': { begin: '1943-12-19' } }, { id: 'nope', name: 'x' }] });
    expect(p.artists).toEqual([{ id: '7e570000-0000-4000-8000-000000000001', latin: 'Mulatu Astatke', begin: 1943 }]);
    expect(a.tagQuery({ genre: 'Funk / Soul', style: 'Boogie' })).toBe('(tag:"boogie" OR tag:"funk" OR tag:"soul" OR tag:"disco")'); expect(a.tagQuery({ genre: null, style: null })).toBeNull();
  });
});

describe('settings', () => {
  it('ignores address and speed overrides unless NODE_ENV=test', () => {
    const over = { WORLD_CRATE_DISCOGS_URL: 'http://evil', WORLD_CRATE_MUSICBRAINZ_URL: 'http://evil', WORLD_CRATE_IMAGES_URL: 'http://evil', WORLD_CRATE_YOUTUBE_URL: 'http://evil', WORLD_CRATE_TEST_RATE: '9999', WORLD_CRATE_TEST_MB_GAP: '1' };
    for (const NODE_ENV of [undefined, '', 'production', 'development', 'TEST']) {
      expect(cfg.upstreams({ ...over, NODE_ENV })).toEqual({ discogs: 'https://api.discogs.com', musicbrainz: 'https://musicbrainz.org', images: null, youtube: 'https://www.youtube.com' });
      expect(cfg.limits({ ...over, NODE_ENV })).toEqual({ perMinute: 60, musicbrainzGapMs: 1100 });
    }
    expect(cfg.upstreams({ ...over, NODE_ENV: 'test' }).discogs).toBe('http://evil');
  });
  it('reads .env the way Windows editors save it', () => {
    for (const s of ['DISCOGS_TOKEN=abc', '# note\r\nDISCOGS_TOKEN = "abc" \r\n', '\uFEFFDISCOGS_TOKEN=abc', "export DISCOGS_TOKEN='abc'"]) expect(cfg.parseEnvToken(Buffer.from(s))).toBe('abc');
    expect(cfg.parseEnvToken(Buffer.from('\uFEFFDISCOGS_TOKEN=abc\r\n', 'utf16le'))).toBe('abc');
    for (const s of ['', 'DISCOGS_TOKEN=', '#DISCOGS_TOKEN=abc', 'OTHER=1']) expect(cfg.parseEnvToken(Buffer.from(s))).toBeNull();
  });
});
