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
    
  });
});

describe('unknown owner counts', () => {
  it('is unknown, not zero', () => {
    for (const r of [rarity(null, null), rarity(NaN, -3), rarity(null, 12)]) expect(r).toMatchObject({ have: null, score: 50, tier: 'unknown' });
    expect(rarity(null, null).label).toBe("Discogs doesn't say how many people have it"); expect(rarity(0, null)).toMatchObject({ have: 0, want: null, tier: 'ghost' });
    const r = (community?: unknown) => d.parseSearchResult({ id: 1, title: 'a - b', country: 'US', community })!.rarity;
    expect(r().have).toBeNull(); expect(r({}).have).toBeNull(); expect(r({ have: null }).have).toBeNull(); expect(r({ have: 0, want: 2 })).toMatchObject({ have: 0, want: 2 });
    expect(d.parseRelease({ id: 4 }, [])!.rarity.tier).toBe('unknown');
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
    expect(d.parseSearchResult({ id: 1, title: 'No dash', country: 'Panama' })).toMatchObject({ artist: 'Unknown artist', title: 'No dash', year: null, label: null, catno: null, thumb: null, cover: null, genres: [], rarity: { have: null } });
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
  const run = (tracks: Track[], ...videos: Video[]) => Object.fromEntries(Object.entries(matchVideos(tracks, videos, 'Mulatu Astatke', 'Ethiopian Modern Instrumentals Hits', ['Amha Records', 'Ethiopia'])).map(([k, x]) => [k, x.title]));
  const tracks = [t('0', 'Yèkèrmo Sèw', '4:15'), t('1', 'Metché Dershé', '3:50'), t('2', 'Love', '3:00')];
  it.each([['Mulatu Astatke - Yekermo Sew', '0'], ['Yekermo Sew (official audio)', '0'], ['Mulatu Astatke - Yekermo Sew (Ethiopia, Amha Records 1969) [HQ vinyl rip]', '0'], ['Mulatu Astatke | Yekermo Sew (Remastered 2005) [HD]', '0'], ['Mulatu Astatke ‎– Yèkèrmo Sèw (1969) HQ vinyl', '0'], ['A2. Metche Dershe', '1'], ['Mulatu Astatke "Love"', '2'], ['MULATU ASTATKE Metché Dershé official audio', '1']])('%s', (title, key) => { expect(run(tracks, v(title))).toEqual({ [key]: title }); });
  it.each(['Mulatu Astatke - Yekermo Sew (Live)', 'Yekermo Sew remix', 'Mulatu Astatke interview', 'All My Love', 'Love Supreme', 'Someone Else plays Yekermo Sew', 'Yekermo Sew (A Man of Experience)', 'Yekermo Sew (Rod Stewart)', 'Yekermo Sew (Rod Stewart cover)', 'Mulatu Astatke - Yekermo Sew (Female Vocal)', 'Mulatu Astatke - Yekermo Sew (Male Vocal)', 'Mulatu Astatke Megamix (Yekermo Sew)', 'Yekermo Sew Medley', 'Yekermo Sew (Extended Mix)', 'Yekermo Sew (12" Version)', 'Yekermo Sew (Nonstop Mix)', 'Yekermo Sew (sampled by Nas)', 'Yekermo Sew [Karaoke]', 'Yekermo Sew (DJ Koze)', 'Mulatu Astatke - Yekermo Sew / Metche Dershe', 'Yekermo Sew + Love', 'Mulatu Astatke - Yekermo Sew, Metche Dershe & Love', 'Mulatu Astatke', ''])('leaves "%s" alone', (title) => { expect(run(tracks, v(title))).toEqual({}); });
  it('rejects a length that cannot be the track', () => { expect(run(tracks, v('Mulatu Astatke - Yekermo Sew', 2400))).toEqual({}); expect(run(tracks, v('Mulatu Astatke - Yekermo Sew', 258))).toEqual({ 0: 'Mulatu Astatke - Yekermo Sew' }); });
  it('allows 1.35 times the known length and no more', () => {
    const y = 'Mulatu Astatke - Yekermo Sew'; // 4:15 = 255 s
    expect(run(tracks, v(y, 344))).toEqual({ 0: y }); expect(run(tracks, v(y, 345))).toEqual({}); expect(run(tracks, v(y, 150))).toEqual({});
  });
  it('refuses very long videos when the track length is unknown', () => {
    const one = [t('0', 'Yekermo Sew')], y = 'Mulatu Astatke - Yekermo Sew';
    expect(run(one, v(y, 720))).toEqual({ 0: y }); expect(run(one, v(y, 721))).toEqual({}); expect(run(one, v(y))).toEqual({ 0: y });
  });
  it('matches bracketed parts that belong to the track title, and keeps vocal versions apart', () => {
    const long = [t('0', 'Yekermo Sew (A Man Of Experience And Wisdom)')];
    for (const x of ['Yekermo Sew', 'Mulatu Astatke - Yekermo Sew (A Man of Experience)']) expect(run(long, v(x))).toEqual({ 0: x });
    const sexes = [t('0', 'Blue Moon (Female Vocal)'), t('1', 'Blue Moon (Male Vocal)'), t('2', 'Blue Moon')];
    expect(run(sexes, v('Blue Moon (Male Vocal)'), v('Mulatu Astatke - Blue Moon'), v('Blue Moon (Female Vocal)'))).toEqual({ 0: 'Blue Moon (Female Vocal)', 1: 'Blue Moon (Male Vocal)', 2: 'Mulatu Astatke - Blue Moon' });
  });
  it('a writer credit does not explain a cover', () => {
    const cover = [{ ...t('0', 'Maggie May'), credits: [{ name: 'Rod Stewart', role: 'Written-By' }] }], guest = [{ ...t('0', 'Maggie May'), credits: [{ name: 'Rod Stewart', role: 'Featuring' }] }];
    expect(run(cover, v('Maggie May (Rod Stewart)'))).toEqual({}); expect(run(guest, v('Maggie May (feat. Rod Stewart)'))).toEqual({ 0: 'Maggie May (feat. Rod Stewart)' });
  });
  it('gives both sides of a single to the record, never to one side', () => {
    const single = [t('0', 'Blue Rain', '3:00'), t('1', 'Red Sun', '3:10')], both = 'Mulatu Astatke - Blue Rain / Red Sun';
    const m = (x: Video) => Object.keys(matchVideos(single, [x], 'Mulatu Astatke', 'Blue Rain / Red Sun'));
    expect(m(v(both, 372))).toEqual(['*']); expect(m(v(both, 182))).toEqual([]); expect(m(v(both))).toEqual([]); expect(m(v('Mulatu Astatke - Red Sun', 191))).toEqual(['1']);
  });
  it('is not confused by a track inside a longer one or inside the artist name', () => {
    expect(run([t('0', 'Rain'), t('1', 'Rain On Me')], v('Mulatu Astatke - Rain On Me'))).toEqual({ 1: 'Mulatu Astatke - Rain On Me' });
    expect(Object.keys(matchVideos([t('0', 'Love'), t('1', 'Seven And Seven')], [v('Love - Seven And Seven')], 'Love', 'Da Capo'))).toEqual(['1']);
  });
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
  it('takes only a credit that is exactly the unique Discogs name', () => {
    expect(a.soleCredit('JOHN SMITH (3)', 'John Smith (3)')).toBe(true);
    for (const [raw, name] of [['Earth, Wind & Fire', 'Earth'], ['Simon & Garfunkel', 'Simon'], ['J. Smith*', 'J. Smith'], ['John Smith', 'John Smith (3)'], ['John Smith (4)', 'John Smith (3)'], ['Fruko Y Sus Tesos', 'Fruko'], ['Various', 'Bob'], ['', '']]) expect(a.soleCredit(raw, name), raw).toBe(false);
  });
  it('reads a discography: main records only', () => {
    expect(a.readDiscography({ pagination: { pages: 4 }, releases: [{ id: 1, type: 'release', role: 'Main' }, { id: 2, type: 'master', main_release: 3, role: 'Main' }, { id: 4, type: 'release', role: 'TrackAppearance' }, { id: 5, type: 'release', role: 'Producer' }] })).toEqual({ releases: [1, 3], masters: [2], pages: 4 });
    expect(a.readDiscography({})).toEqual({ releases: [], masters: [], pages: 1 });
  });
  it('finds the Discogs link', () => {
    expect(a.discogsLink({ relations: [{ type: 'wikidata', url: { resource: 'x' } }, { type: 'discogs', url: { resource: 'https://www.discogs.com/artist/90559' } }] })).toBe(90559);
    expect(a.discogsLink({ relations: [{ type: 'discogs', url: { resource: 'https://www.discogs.com/label/5' } }] })).toBeNull(); expect(a.discogsLink({})).toBeNull();
    expect(a.readArtists({ count: 2, artists: [{ id: '7e570000-0000-4000-8000-000000000001', name: 'ሙላቱ አስታጥቄ', 'life-span': { begin: '1943-12-19' } }, { id: 'nope', name: 'x' }] }).artists).toEqual([{ id: '7e570000-0000-4000-8000-000000000001', begin: 1943 }]);
    expect(a.tagQuery({ genre: 'Funk / Soul', style: 'Boogie' })).toBe('(tag:"boogie" OR tag:"funk" OR tag:"soul" OR tag:"disco")'); expect(a.tagQuery({ genre: null, style: null })).toBeNull();
  });
});

describe('what counts as proof', () => {
  it('believes year ranges only when the whole decade shows up', async () => {
    const { rangeEvidence } = await import('./search'), many = (ys: number[]) => Array.from({ length: 100 }, (_, i) => ys[i % ys.length]);
    expect(rangeEvidence({ items: 400_000, years: many([1970, 1972, 1975, 1978, 1979]) }, 2_000_000)).toBe('yes');
    expect(rangeEvidence({ items: 40_000, years: many([1970]) }, 2_000_000)).toBe('unsure'); // read as "1970", or merely bunched: ask more
    expect(rangeEvidence({ items: 2_000_000, years: many([1970, 1972, 1975, 1979]) }, 2_000_000)).toBe('no'); // ignored
    expect(rangeEvidence({ items: 400_000, years: many([1970, 1972, 1975, 1985]) }, 2_000_000)).toBe('no');
    expect(rangeEvidence({ items: 5, years: [1970, 1972, 1975, 1979, 1971] }, 2_000_000)).toBe('no'); expect(rangeEvidence({ items: 0, years: [] }, 9)).toBe('no');
    expect(rangeEvidence({ items: 400_000, years: many([1970, 1972, 1975, 1979]) }, null)).toBe('no');
  });
  it('knows which names hide inside others', async () => {
    const { contained } = await import('./search');
    for (const n of ['Guinea', 'Sudan', 'Samoa', 'Vietnam', 'Rhodesia', 'Germany', 'Netherlands', 'Niger', 'Japan', 'US']) expect(contained(n), n).toBe(true);
    for (const n of ['Panama', 'Ethiopia', 'Brazil', 'Tuvalu', 'Equatorial Guinea']) expect(contained(n), n).toBe(false);
  });
  it('gives each former state only its years, and keeps undated records only when they can be from no other time', async () => {
    const { namesFor, queryFor } = await import('./search'), { byId } = await import('../../shared/countries');
    const q = (id: string, name: string, decade: number | null) => { const n = namesFor(byId[id], decade).find((x) => x.name === name); return n && queryFor(n, { genre: null, style: null, decade }); };
    expect(q('HR', 'Yugoslavia', 1990)).toMatchObject({ year: '1990-1991' }); expect(q('HR', 'Yugoslavia', null)).toMatchObject({ year: '1918-1991', within: null }); expect(q('HR', 'Yugoslavia', 2000)).toBeUndefined();
    expect(q('IL', 'Palestine', null)).toMatchObject({ year: '1920-1948', within: null }); expect(q('IL', 'Palestine', 1940)).toMatchObject({ year: '1940-1948' }); expect(q('PS', 'Palestine', null)).toMatchObject({ year: null, within: null });
    expect(q('CD', 'Zaire', null)).toMatchObject({ year: null, within: { range: '1971-1997', undated: true } }); expect(q('RU', 'USSR', null)).toMatchObject({ year: null, within: { undated: true } }); expect(q('EE', 'USSR', null)).toMatchObject({ year: '1940-1991' });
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

describe('disk limits and restarts', () => {
  it('drops the oldest answers when the cache is too big', async () => {
    const { db } = await import('../lib/db'), c = await import('./cache');
    db.exec('DELETE FROM music_cache');
    for (let i = 0; i < 50; i++) { c.put(`k${i}`, 'search', null, { x: Array.from({ length: 400 }, () => Math.random()) }); db.prepare('UPDATE music_cache SET at = ? WHERE key = ?').run(Date.now() - (50 - i) * 1000, `k${i}`); }
    const size = () => (db.prepare('SELECT SUM(LENGTH(body)) AS n FROM music_cache').get() as { n: number }).n, full = size();
    c.pruneCache(full); expect(size()).toBe(full);
    c.pruneCache(full / 2); expect(size()).toBeLessThanOrEqual(full * 0.42); expect(size()).toBeGreaterThan(full * 0.3); expect(c.peek('k0')).toBeNull(); expect(c.peek('k49')).not.toBeNull();
    expect(c.MAX_CACHE).toBe(300 * 1024 * 1024); expect(img.MAX_DISK).toBe(2 * 1024 ** 3);
  });
  it('drops the oldest covers too', async () => {
    const { mkdirSync, writeFileSync, utimesSync, readdirSync } = await import('node:fs'), { DATA_DIR } = await import('../lib/db'), dir = join(DATA_DIR, 'img', 'aa');
    mkdirSync(dir, { recursive: true });
    for (let i = 0; i < 10; i++) { writeFileSync(join(dir, `${i}.png`), Buffer.alloc(1000)); utimesSync(join(dir, `${i}.png`), 1000 + i, 1000 + i); }
    await img.pruneImages(5000); expect(readdirSync(dir).sort()).toEqual(['6.png', '7.png', '8.png', '9.png']);
  });
  it('remembers what was sent in the last minute, and doubts odd times', async () => {
    const { db } = await import('../lib/db'), c = await import('./cache'), now = Date.now();
    c.rememberSend(); expect(c.recentSends().length).toBeGreaterThan(0);
    const set = (v: string) => db.prepare("INSERT INTO music_meta VALUES ('sent', ?, 0) ON CONFLICT(key) DO UPDATE SET value = excluded.value").run(v);
    set(JSON.stringify([now - 90_000, now - 30_000, now + 3_600_000, 'x', null])); expect(c.recentSends(now)).toEqual([30_000, 0]); // a time in the future: the clock went back
    for (const bad of ['', '{', '5', 'null']) { set(bad); expect(c.recentSends(now)).toEqual([]); }
  });
});
