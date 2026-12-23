import { mkdtempSync, readFileSync, readdirSync, rmSync, writeFileSync } from 'node:fs';
import type { Server } from 'node:http';
import type { AddressInfo } from 'node:net';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import express from 'express';
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import type { Backup, Entry, NewEntry, Playlist, ReleaseCard } from '../../shared/types';

// Made-up records, used only to exercise the storage code.
const card = (id: number, o: Partial<ReleaseCard> = {}): ReleaseCard => ({
  id, title: `Title ${id}`, artist: `Artist ${id}`, year: 1974, country: 'Panama', countryId: 'PA', genres: ['Latin'], styles: ['Cumbia'], formats: ['Vinyl', 'LP'], label: 'Test label', catno: 'T-1',
  thumb: null, cover: '/api/img?u=x', rarity: { have: 12, want: 40, score: 88, tier: 'rare', label: 'Rare' }, ...o,
});
const track = (key: string, title = `Track ${key}`) => ({ key, position: `A${key}`, title, duration: '3:10' });
const entry = (id: number, o: Partial<NewEntry> = {}): NewEntry => ({ release: card(id), track: null, video: null, ...o });

let dir: string, server: Server, base: string, db: typeof import('../lib/db').db;
const open = async (): Promise<void> => {
  vi.resetModules();
  process.env.WORLD_CRATE_DATA = dir;
  ({ db } = await import('../lib/db'));
  const { playlistRouter } = await import('./router');
  const { errorHandler } = await import('../lib/http');
  const app = express();
  app.use(express.json({ limit: '60mb' }));
  app.use('/api', playlistRouter);
  app.use(errorHandler);
  server = await new Promise<Server>((r) => { const s = app.listen(0, '127.0.0.1', () => r(s)); });
  base = `http://127.0.0.1:${(server.address() as AddressInfo).port}/api`;
};
const close = async (): Promise<void> => { await new Promise((r) => { server.close(r); server.closeAllConnections(); }); db.close(); };
beforeEach(async () => { dir = mkdtempSync(join(tmpdir(), 'wc-d-')); await open(); });
afterEach(async () => { await close(); rmSync(dir, { recursive: true, force: true }); });

const req = async <T>(method: string, path: string, body?: unknown): Promise<{ status: number; body: T; headers: Headers }> => {
  const r = await fetch(base + path, { method, headers: { 'content-type': 'application/json' }, body: body === undefined ? undefined : JSON.stringify(body) });
  const t = await r.text();
  return { status: r.status, headers: r.headers, body: (r.headers.get('content-type')?.includes('json') ? JSON.parse(t) : t) as T };
};
type Err = { error: { code: string; message: string } };
const make = async (name = 'Drums', type: Playlist['type'] = 'samples'): Promise<Playlist> => (await req<Playlist>('POST', '/playlists', { name, type, color: '#ff6a2c', label: 'DRUMS' })).body;
const add = async (p: string, e: NewEntry): Promise<Entry & { existing?: true }> => (await req<Entry>('POST', `/playlists/${p}/entries`, e)).body;
const names = async (): Promise<string[]> => (await req<Playlist[]>('GET', '/playlists')).body.map((p) => p.name);
const order = async (p: string): Promise<number[]> => (await req<Entry[]>('GET', `/playlists/${p}/entries`)).body.map((e) => e.release.id);

describe('playlists', () => {
  it('creates, lists, changes and counts', async () => {
    expect((await req('GET', '/playlists')).body).toEqual([]);
    const p = await make();
    expect(p).toMatchObject({ name: 'Drums', type: 'samples', color: '#ff6a2c', label: 'DRUMS', count: 0 });
    await add(p.id, entry(1));
    expect((await req<Playlist[]>('GET', '/playlists')).body[0].count).toBe(1);
    const u = await req<Playlist>('PATCH', `/playlists/${p.id}`, { name: '  Breaks ', color: '#4fa3a5' });
    expect(u.body).toMatchObject({ name: 'Breaks', color: '#4fa3a5', label: 'DRUMS', count: 1 });
  });
  it('explains bad input with a 400', async () => {
    const p = await make();
    for (const [method, path, body] of [
      ['POST', '/playlists', { name: ' ', type: 'songs', color: '#ff6a2c', label: '' }], ['POST', '/playlists', { name: 'x', type: 'albums', color: '#ff6a2c', label: '' }],
      ['POST', '/playlists', { name: 'x', type: 'songs', color: 'red', label: '' }], ['POST', '/playlists', []], ['POST', '/playlists', { name: 'x'.repeat(81), type: 'songs', color: '#ff6a2c', label: '' }],
      ['PATCH', `/playlists/${p.id}`, {}], ['PUT', '/playlists/order', { ids: [p.id, p.id] }], ['PUT', '/playlists/order', { ids: ['nope'] }], ['PUT', '/playlists/order', {}],
      ['POST', `/playlists/${p.id}/entries`, {}], ['POST', `/playlists/${p.id}/entries`, { ...entry(1), release: { ...card(1), cover: 'https://elsewhere.example/x.jpg' } }],
      ['POST', `/playlists/${p.id}/entries`, { ...entry(1), bpm: 'fast' }], ['POST', `/playlists/${p.id}/entries`, { ...entry(1), video: { youtubeId: 'short', title: '', seconds: null } }],
      ['POST', `/playlists/${p.id}/entries`, { ...entry(1), markers: [{ id: 'a', seconds: -1, note: '' }] }],
      ['GET', '/entries?status=done'], ['GET', '/entries?bpmMin=120&bpmMax=90'], ['GET', '/entries?bpmMin=abc'], ['GET', '/entries?key=H'],
    ] as const) {
      const r = await req<Err>(method, path, body);
      expect([r.status, r.body.error?.code], `${method} ${path} ${JSON.stringify(body)?.slice(0, 80)}`).toEqual([400, 'bad_request']);
      expect(r.body.error.message).toMatch(/\.$/);
    }
    for (const [m, u, b] of [['PATCH', '/playlists/x', { name: 'a' }], ['DELETE', '/playlists/x'], ['POST', '/playlists/x/restore'], ['POST', '/playlists/x/duplicate'], ['GET', '/playlists/x/entries'], ['POST', '/playlists/x/entries', entry(1)], ['PATCH', '/entries/x', { note: 'a' }], ['DELETE', '/entries/x'], ['POST', '/entries/x/restore'], ['GET', '/export.csv?playlist=x']] as const)
      expect((await req<Err>(m, u, b)).status, `${m} ${u}`).toBe(404);
  });
  it('keeps the order I set and puts an undone delete back in place', async () => {
    const [a, b, c, d] = [await make('A'), await make('B'), await make('C'), await make('D')];
    await add(b.id, entry(1)); await add(b.id, entry(2));
    expect((await req('PUT', '/playlists/order', { ids: [d.id, b.id, a.id, c.id] })).status).toBe(204);
    expect(await names()).toEqual(['D', 'B', 'A', 'C']);
    expect((await req('DELETE', `/playlists/${b.id}`)).status).toBe(204);
    expect((await req('DELETE', `/playlists/${b.id}`)).status).toBe(204);
    expect(await names()).toEqual(['D', 'A', 'C']);
    expect((await req('GET', `/playlists/${b.id}/entries`)).status).toBe(404);
    expect((await req<Entry[]>('GET', '/entries')).body).toEqual([]);
    await req('PUT', '/playlists/order', { ids: [c.id, d.id, a.id] });
    expect((await req<Playlist>('POST', `/playlists/${b.id}/restore`)).body.count).toBe(2);
    expect(await names()).toEqual(['C', 'D', 'B', 'A']);
    expect(await order(b.id)).toEqual([1, 2]);
  });
  it('duplicates right after the original, markers included, and the copy is independent', async () => {
    const a = await make('A'); await make('B');
    const e = await add(a.id, entry(1, { markers: [{ id: 'm1', seconds: 102, note: 'drum break' }], bpm: 92.5, tags: ['drums'] }));
    await add(a.id, entry(2));
    const copy = await req<Playlist>('POST', `/playlists/${a.id}/duplicate`);
    expect(copy.status).toBe(201);
    expect(await names()).toEqual(['A', 'A copy', 'B']);
    await req('POST', `/playlists/${a.id}/duplicate`);
    expect(await names()).toEqual(['A', 'A copy 2', 'A copy', 'B']);
    const [x, y] = (await req<Entry[]>('GET', `/playlists/${copy.body.id}/entries`)).body;
    expect(x).toMatchObject({ bpm: 92.5, tags: ['drums'], markers: [{ seconds: 102, note: 'drum break' }] });
    expect(y.release.id).toBe(2);
    expect(x.id).not.toBe(e.id);
    await req('PATCH', `/entries/${x.id}`, { markers: [] });
    expect((await req<Entry[]>('GET', `/playlists/${a.id}/entries`)).body[0].markers).toHaveLength(1);
  });
});

describe('entries', () => {
  it('stores the same record twice only when the track differs, and says when it was there', async () => {
    const p = await make();
    const url = `/playlists/${p.id}/entries`;
    const first = await req<Entry & { existing?: true }>('POST', url, entry(1));
    expect(first.status).toBe(201);
    expect(first.body.existing).toBeUndefined();
    const again = await req<Entry & { existing?: true }>('POST', url, entry(1, { note: 'ignored' }));
    expect([again.status, again.body.existing, again.body.id, again.body.note]).toEqual([200, true, first.body.id, '']);
    expect((await req('POST', url, entry(1, { track: track('0') }))).status).toBe(201);
    expect((await req('POST', url, entry(1, { track: track('1') }))).status).toBe(201);
    expect((await req('POST', url, entry(1, { track: track('1') }))).status).toBe(200);
    expect(await order(p.id)).toEqual([1, 1, 1]);
  });
  it('changes every sample field, sorts markers and accepts flats', async () => {
    const p = await make(), e = await add(p.id, entry(1));
    const r = await req<Entry>('PATCH', `/entries/${e.id}`, { note: 'n', bpm: 93.456, musicalKey: 'Bbm', tags: ['horns', 'drums', 'drums'], status: 'chopped', video: { youtubeId: 'abcdefghijk', title: 'v', seconds: 200 }, markers: [{ id: 'b', seconds: 185.256, note: 'fill' }, { id: 'a', seconds: 102, note: 'drum break' }] });
    expect(r.body).toMatchObject({ note: 'n', bpm: 93.46, musicalKey: 'A#m', tags: ['drums', 'horns'], status: 'chopped', video: { youtubeId: 'abcdefghijk' }, markers: [{ id: 'a', seconds: 102 }, { id: 'b', seconds: 185.26 }] });
    expect((await req<Entry>('PATCH', `/entries/${e.id}`, { bpm: null, musicalKey: null })).body).toMatchObject({ bpm: null, musicalKey: null, note: 'n' });
  });
  it('restores a deleted record between its neighbours, even after a reorder', async () => {
    const p = await make(), es = [];
    for (const i of [1, 2, 3, 4]) es.push(await add(p.id, entry(i, { markers: [{ id: `m${i}`, seconds: i, note: 'x' }] })));
    await req('DELETE', `/entries/${es[1].id}`);
    await req('DELETE', `/entries/${es[2].id}`);
    expect(await order(p.id)).toEqual([1, 4]);
    await req('PUT', `/playlists/${p.id}/order`, { ids: [es[3].id, es[0].id] });
    expect((await req<Entry>('POST', `/entries/${es[2].id}/restore`)).body.markers).toHaveLength(1);
    await req('POST', `/entries/${es[1].id}/restore`);
    expect(await order(p.id)).toEqual([4, 1, 2, 3]);
    expect((await req('PUT', `/playlists/${p.id}/order`, { ids: [es[2].id] })).status).toBe(204);
    expect(await order(p.id)).toEqual([3, 4, 1, 2]);
  });
  it('undo wins over a plain copy saved in between', async () => {
    const p = await make(), e = await add(p.id, entry(1, { note: 'keep me' }));
    await req('DELETE', `/entries/${e.id}`);
    await add(p.id, entry(1));
    await req('POST', `/entries/${e.id}/restore`);
    const left = (await req<Entry[]>('GET', `/playlists/${p.id}/entries`)).body;
    expect(left.map((x) => x.note)).toEqual(['keep me']);
  });
  it('moves to another crate and refuses when it is already there', async () => {
    const a = await make('A'), b = await make('B');
    const e = await add(a.id, entry(1, { bpm: 90 })); await add(b.id, entry(2));
    expect((await req<Entry>('PATCH', `/entries/${e.id}`, { playlistId: b.id })).body).toMatchObject({ playlistId: b.id, bpm: 90 });
    expect(await order(b.id)).toEqual([2, 1]);
    expect(await order(a.id)).toEqual([]);
    const again = await add(a.id, entry(1));
    const r = await req<Err>('PATCH', `/entries/${again.id}`, { playlistId: b.id });
    expect([r.status, r.body.error.message]).toEqual([400, 'It is already in B.']);
    expect((await req('PATCH', `/entries/${again.id}`, { playlistId: 'gone' })).status).toBe(404);
  });
  it('shows the video I pasted for exactly that track', async () => {
    const p = await make();
    db.prepare('INSERT INTO videos VALUES (?,?,?,?,?,?)').run(1, '3', 'PASTED_0001', 'Mine', 100, 'now');
    await add(p.id, entry(1, { track: track('3'), video: { youtubeId: 'discogs_001', title: '', seconds: null } }));
    await add(p.id, entry(1));
    const [t, whole] = (await req<Entry[]>('GET', `/playlists/${p.id}/entries`)).body;
    expect(t.video?.youtubeId).toBe('PASTED_0001');
    expect(whole.video).toBeNull();
  });
});

describe('search', () => {
  it('matches every field without caring about case or accents, and combines filters', async () => {
    const s = await make('S'), g = await make('G', 'songs');
    await add(s.id, entry(1, { release: card(1, { artist: 'Los Ángeles Negros', title: 'Déjenme Si Estoy Llorando', label: 'Odeón', country: 'Zaire' }), track: track('0', 'Corazón'), note: 'Warm piano', markers: [{ id: 'm', seconds: 5, note: 'Bajo sólo' }], bpm: 92, musicalKey: 'Am', tags: ['bass', 'keys'], status: 'chopped' }));
    await add(s.id, entry(2, { bpm: 120, musicalKey: 'C', tags: ['drums'] }));
    await add(g.id, entry(3, { release: card(3, { artist: 'ሙላቱ አስታጥቄ', title: 'Løst' }) }));
    const find = async (q: string): Promise<number[]> => (await req<Entry[]>('GET', `/entries?${q}`)).body.map((e) => e.release.id);
    for (const q of ['ANGELES', 'dejenme', 'corazon', 'odeon', 'zaire', 'PIANO', 'solo', 'angeles%20solo']) expect(await find(`q=${q}`), q).toEqual([1]);
    expect(await find('q=angeles%20nothing')).toEqual([]);
    expect(await find(`q=${encodeURIComponent('ሙላቱ')}`)).toEqual([3]);
    expect(await find('q=lost')).toEqual([3]);
    expect(await find('')).toEqual([1, 2, 3]);
    expect(await find('type=songs')).toEqual([3]);
    expect(await find('status=to-chop')).toEqual([2]); // songs have no status
    expect(await find('tag=bass')).toEqual([1]);
    expect(await find('key=Am')).toEqual([1]);
    expect(await find('bpmMin=90&bpmMax=92')).toEqual([1]);
    expect(await find('bpmMin=93')).toEqual([2]);
    expect(await find(`playlistId=${g.id}`)).toEqual([3]);
    expect(await find('tag=bass&bpmMin=100')).toEqual([]);
  });
});

describe('CSV', () => {
  it('opens in Excel: BOM, quoting, no formulas, markers and links', async () => {
    const p = await make('Breaks, "raw"');
    await add(p.id, entry(7, { release: card(7, { artist: '=HYPERLINK("http://x")', title: 'Canción, "viva"', label: '+507', catno: '@x' }), track: track('0', '-1'), note: 'two\nlines', video: { youtubeId: 'abcdefghijk', title: '', seconds: null }, markers: [{ id: 'b', seconds: 185, note: 'fill' }, { id: 'a', seconds: 102.4, note: 'drum break' }, { id: 'c', seconds: 3723, note: '' }], bpm: 92.5, musicalKey: 'F#m', tags: ['drums', 'bass'] }));
    const raw = await fetch(`${base}/export.csv?playlist=${p.id}`);
    const bytes = new Uint8Array(await raw.arrayBuffer());
    expect([...bytes.slice(0, 3)]).toEqual([0xef, 0xbb, 0xbf]);
    expect(raw.headers.get('content-disposition')).toMatch(/^attachment; filename="World Crate Breaks, raw .*\.csv"/);
    const csv = new TextDecoder().decode(bytes);
    for (const part of ['"Breaks, ""raw"""', `"'=HYPERLINK(""http://x"")"`, '"Canción, ""viva"""', "'+507", "'@x", "'-1", '"two\nlines"', '"1:42 drum break; 3:05 fill; 1:02:03"', '92.5', 'F#m', '"drums, bass"', 'to chop', 'https://www.discogs.com/release/7', 'https://www.youtube.com/watch?v=abcdefghijk']) expect(csv).toContain(part);
    expect(csv.endsWith('\r\n')).toBe(true);
  });
  it('writes one row per entry in shelf order, and only the header when empty', async () => {
    expect((await req<string>('GET', '/export.csv')).body.trim().split('\r\n')).toHaveLength(1);
    const a = await make('A'), b = await make('B', 'songs');
    await add(b.id, entry(3)); await add(a.id, entry(1)); await add(a.id, entry(2));
    const rows = (await req<string>('GET', '/export.csv')).body.trim().split('\r\n').slice(1);
    expect(rows.map((r) => r.split(',').slice(0, 4).join())).toEqual(['A,Samples,1,Artist 1', 'A,Samples,2,Artist 2', 'B,Songs,1,Artist 3']);
  });
});

describe('backup and restore', () => {
  const fill = async (): Promise<Backup> => {
    const a = await make('A'), b = await make('Canción', 'songs');
    await add(a.id, entry(1, { track: track('2'), markers: [{ id: 'm1', seconds: 102.4, note: 'drum break' }], bpm: 92.5, musicalKey: 'Am', tags: ['drums'], status: 'used', note: 'ñ' }));
    await add(a.id, entry(2)); await add(b.id, entry(1));
    db.prepare('INSERT INTO videos VALUES (?,?,?,?,?,?)').run(1, '2', 'PASTED_0001', 'Mine', 100, 'now');
    return (await req<Backup>('GET', '/backup.json')).body;
  };
  const same = (b: Backup) => ({ ...b, exportedAt: '' });

  it('round trips everything and writes a safety copy first', async () => {
    const b = await fill();
    expect([b.playlists.length, b.entries.length, b.videos.length]).toEqual([2, 3, 1]);
    await make('Made after the backup');
    db.exec('DELETE FROM videos');
    const r = await req<{ playlists: number; entries: number; safetyBackup: string }>('POST', '/restore', b);
    expect(r.body).toMatchObject({ playlists: 2, entries: 3 });
    expect((JSON.parse(readFileSync(r.body.safetyBackup, 'utf8')) as Backup).playlists.map((p) => p.name)).toContain('Made after the backup');
    expect(same((await req<Backup>('GET', '/backup.json')).body)).toEqual(same(b));
  });
  it('refuses a bad file as a whole and leaves the data alone', async () => {
    const b = await fill(), before = same(b);
    const broken: [string, unknown][] = [
      ['other app', { ...b, app: 'x' }], ['version', { ...b, version: 2 }], ['no crates', { ...b, playlists: undefined }], ['orphan', { ...b, playlists: b.playlists.slice(1) }],
      ['same id', { ...b, entries: [...b.entries, b.entries[0]] }], ['late mistake', { ...b, entries: [...b.entries.slice(0, 2), { ...b.entries[2], release: { id: 'x' } }] }],
      ['bad video', { ...b, videos: [{ releaseId: 1, trackKey: '1', video: { youtubeId: '<script>', title: '', seconds: null } }] }], ['list', []], ['null', null],
    ];
    for (const [name, file] of broken) expect((await req<Err>('POST', '/restore', file)).status, name).toBe(400);
    expect((await req<Err>('POST', '/restore', broken[5][1])).body.error.message).toMatch(/^Record 3: /);
    expect(same((await req<Backup>('GET', '/backup.json')).body)).toEqual(before);
    expect(readdirSync(dir)).not.toContain('backups');
  });
  it('survives closing and reopening the database', async () => {
    const b = same(await fill());
    await close(); await open();
    expect(same((await req<Backup>('GET', '/backup.json')).body)).toEqual(b);
  });
  it('writes one daily backup and keeps the newest 14', async () => {
    const { dailyBackup, BACKUP_DIR } = await import('./backup');
    expect(dailyBackup()).toBeNull(); // nothing to back up yet
    await fill();
    for (let i = 1; i <= 16; i++) expect(dailyBackup(new Date(2026, 0, i))).toBeTruthy();
    expect(dailyBackup(new Date(2026, 0, 16))).toBeNull();
    writeFileSync(join(BACKUP_DIR, 'before-restore-x.json'), '{}');
    dailyBackup(new Date(2026, 0, 17));
    const files = readdirSync(BACKUP_DIR).sort();
    expect(files).toHaveLength(15);
    expect([files[0], files[1], files[14]]).toEqual(['before-restore-x.json', 'daily-2026-01-04.json', 'daily-2026-01-17.json']);
  });
  it('purges what was deleted more than 30 days ago when it starts', async () => {
    const a = await make('A'), b = await make('B');
    const old = await add(b.id, entry(1)), recent = await add(b.id, entry(2)); await add(a.id, entry(3));
    db.prepare('UPDATE entries SET deleted_at = ? WHERE id = ?').run(new Date(Date.now() - 31 * 864e5).toISOString(), old.id);
    db.prepare('UPDATE entries SET deleted_at = ? WHERE id = ?').run(new Date(Date.now() - 29 * 864e5).toISOString(), recent.id);
    db.prepare('UPDATE playlists SET deleted_at = ? WHERE id = ?').run(new Date(Date.now() - 31 * 864e5).toISOString(), a.id);
    await close(); await open();
    expect((await req('POST', `/entries/${old.id}/restore`)).status).toBe(404);
    expect((await req('POST', `/entries/${recent.id}/restore`)).status).toBe(200);
    expect((await req('POST', `/playlists/${a.id}/restore`)).status).toBe(404);
  });
  it('keeps working when the videos table has another shape', async () => {
    const warn = vi.spyOn(console, 'warn').mockImplementation(() => {});
    const b = await fill();
    db.exec('DROP TABLE videos; CREATE TABLE videos (id TEXT)');
    expect((await req<Backup>('GET', '/backup.json')).body.videos).toEqual([]);
    const r = await req<{ notice?: string }>('POST', '/restore', b);
    expect([r.status, r.body.notice]).toEqual([200, 'Videos you attached by hand could not be restored.']);
    expect(await names()).toEqual(['A', 'Canción']);
    expect(warn).toHaveBeenCalledOnce();
    warn.mockRestore();
  });
  it('stays quick with 3,000 records', async () => {
    const p = await make(), { newEntry } = await import('./validate'), { replaceAll } = await import('./store');
    const at = new Date().toISOString();
    replaceAll([p], Array.from({ length: 3000 }, (_, i) => ({ id: `e${i}`, playlistId: p.id, position: i, addedAt: at, ...newEntry(entry(i + 1)) })), []);
    const t = performance.now();
    expect((await req<Entry[]>('GET', '/entries?q=title%202999')).body).toHaveLength(1);
    expect(performance.now() - t).toBeLessThan(1000);
  });
});
