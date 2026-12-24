import { beforeEach, describe, expect, it } from 'vitest';
import type { Rec } from '@shared/types';
import { toCsv } from './csv';
import { _close } from './db';
import * as kept from './index';

const rec = (id: number, o: Partial<Rec> = {}): Rec => ({ id, artist: 'Los Silvertones', title: 'Carmen / Old Buzzard', year: 1971, country: 'PA', place: null, genres: 1, label: 'Loyola', catno: 'L-1', kind: '7"', video: null, spare: null, crop: null, tones: null, ...o });
const empty = async () => { await new Promise((r) => setTimeout(r, 30)); /* the copy of the day is made in the background */ kept._forget(); await _close(); await new Promise<void>((ok, no) => { const r = indexedDB.deleteDatabase('world-crate'); r.onsuccess = () => ok(); r.onerror = () => no(r.error); }); };
const reload = async () => { kept._forget(); await _close(); return kept.load(); };
beforeEach(empty);

/** The database as the first version of the site left it. */
async function firstVersion(): Promise<void> {
  const db = await new Promise<IDBDatabase>((ok) => { const r = indexedDB.open('world-crate', 1); r.onupgradeneeded = () => { for (const [n, keyPath] of [['cache', 'key'], ['facts', 'key'], ['playlists', 'id'], ['entries', 'id'], ['videos', 'key'], ['backups', 'name']]) r.result.createObjectStore(n, { keyPath }); }; r.onsuccess = () => ok(r.result); });
  const t = db.transaction(['playlists', 'entries', 'backups'], 'readwrite');
  for (const p of old.playlists) t.objectStore('playlists').put(p); for (const e of old.entries) t.objectStore('entries').put(e); t.objectStore('backups').put({ name: 'daily-2026-12-20', backup: { app: 'world-crate', version: 1, exportedAt: '2026-12-20T10:00:00.000Z', ...old, videos: [] } });
  await new Promise((ok) => { t.oncomplete = ok; }); db.close();
}
const card = { id: 7001, title: 'La Murga', artist: 'Maximo Rodriguez', masterId: 3, year: 1974, country: 'Panama', countryId: 'PA', genres: ['Latin', 'Funk / Soul'], styles: ['Guaracha'], formats: ['Vinyl', '7"'], label: 'Sally Ruth', catno: null, thumb: null, cover: 'https://i.discogs.com/abc/cover.jpeg', rarity: { have: 12, want: 90 } };
const old = {
  playlists: [{ id: 'p1', name: 'Drums', type: 'samples', color: '#4fa3a5', label: 'DRUMS', position: 0, count: 1, createdAt: '2026-12-19T10:00:00.000Z', updatedAt: '2026-12-19T10:00:00.000Z' }],
  entries: [{ id: 'e1', playlistId: 'p1', position: 0, addedAt: '2026-12-19T11:00:00.000Z', release: card, track: { key: 'A', position: 'A', title: 'La Murga De Panama', duration: '3:10' }, video: { youtubeId: 'abcdefghijk', title: 'x', seconds: 190 }, note: 'slow it down', markers: [{ id: 'm', seconds: 102, note: 'break' }], bpm: 96.5, musicalKey: 'Am', tags: ['drums', 'horns'], status: 'chopped' }],
};

describe('my crates', () => {
  it('are there from the start, and what I save stays', async () => {
    const m = await kept.load(); expect(m.crates.map((c) => c.name)).toEqual(['Songs', 'Samples']); expect(m.target).toBe(m.crates[0].id);
    await kept.add(m.crates[1].id, rec(1)); await kept.add(m.crates[0].id, rec(2)); await kept.edit((await kept.load()).kept[0].id, { note: '1:42 break', bpm: 92 });
    const again = await reload(); expect(again.kept.map((k) => k.rec.id)).toEqual([2, 1]); expect(again.kept[0]).toMatchObject({ note: '1:42 break', bpm: 92, rec: { artist: 'Los Silvertones' } }); expect(again.target).toBe(again.crates[0].id);
  });
  it('take a record out and put it back where it was', async () => {
    const [songs] = (await kept.load()).crates; for (const id of [1, 2, 3]) { await kept.add(songs.id, rec(id)); await new Promise((r) => setTimeout(r, 3)); }
    const two = (await kept.load()).kept[1]; expect((await kept.remove(two.id)).kept).toHaveLength(2); expect((await kept.putBack(two)).kept.map((k) => k.rec.id)).toEqual([3, 2, 1]); expect((await reload()).kept.map((k) => k.rec.id)).toEqual([3, 2, 1]);
  });
  it('can be made, renamed, colored and thrown away, and that can be undone', async () => {
    const made = await kept.newCrate('  Dub  '), dub = made.crates[2]; expect(dub.name).toBe('Dub'); expect(made.target).toBe(dub.id); await kept.add(dub.id, rec(9)); await kept.editCrate(dub.id, { name: 'Dub plates', color: '#123456' });
    const { mine, undo } = await kept.dropCrate(dub.id); expect(mine.crates).toHaveLength(2); expect(mine.kept).toHaveLength(0); expect(mine.target).toBe(mine.crates[0].id);
    await undo(); const m = await reload(); expect(m.crates[2]).toMatchObject({ name: 'Dub plates', color: '#123456' }); expect(m.kept).toHaveLength(1);
    await kept.dropCrate(m.crates[0].id); await kept.dropCrate(m.crates[1].id); await expect(kept.dropCrate(m.crates[2].id)).rejects.toThrow('only crate');
  });
  it('survive many quick presses', async () => { const [c] = (await kept.load()).crates; await Promise.all(Array.from({ length: 40 }, (_, i) => kept.add(c.id, rec(i + 1)))); expect((await reload()).kept).toHaveLength(40); });
});
describe('what I saved in the first version', () => {
  it('comes along, with markers, tags and status as a note', async () => {
    await firstVersion(); const m = await kept.load(); expect(m.crates).toHaveLength(1); expect(m.crates[0]).toMatchObject({ id: 'p1', name: 'Drums', color: '#4fa3a5' });
    expect(m.kept[0]).toMatchObject({ crateId: 'p1', bpm: 96.5, key: 'Am', oldCover: 'https://i.discogs.com/abc/cover.jpeg', rec: { id: 7001, artist: 'Maximo Rodriguez', title: 'La Murga', year: 1974, country: 'PA', kind: '7"', video: 'abcdefghijk' } });
    expect(m.kept[0].note.split('\n')).toEqual(['A La Murga De Panama', '1:42 break', 'drums, horns', 'Chopped', 'slow it down']); expect(m.kept[0].rec.genres).toBe(0b101);
    expect((await kept.copies()).map((c) => c.name)).toContain('daily-2026-12-20'); await kept.restore(await kept.copy('daily-2026-12-20')); expect((await kept.load()).kept).toHaveLength(1);
  });
  it('can be read from an old backup file too', async () => { const { crates, records, undo } = await kept.restore({ app: 'world-crate', version: 1, exportedAt: 'x', ...old, videos: [] }); expect([crates, records]).toEqual([1, 1]); await undo(); expect((await kept.load()).crates).toHaveLength(2); });
});
describe('a backup', () => {
  it('brings everything back, and refuses what is not one', async () => {
    const [a] = (await kept.load()).crates; await kept.add(a.id, rec(5)); const b = JSON.parse(JSON.stringify(await kept.makeBackup())); await empty(); await kept.restore(b); expect((await reload()).kept[0].rec.id).toBe(5);
    for (const [bad, why] of [[{}, 'not a World Crate'], [{ app: 'world-crate', version: 3 }, 'newer version'], [{ ...b, kept: [{ ...b.kept[0], crateId: 'nowhere' }] }, 'not complete'], [{ ...b, kept: [{ ...b.kept[0], rec: { ...b.kept[0].rec, artist: 5 } }] }, 'not right']] as const) await expect(kept.restore(bad)).rejects.toThrow(why);
    expect((await kept.load()).kept).toHaveLength(1); // still what I had
  });
  it('lets no foreign address in', async () => {
    const [a] = (await kept.load()).crates; await kept.add(a.id, rec(5)); const b = JSON.parse(JSON.stringify(await kept.makeBackup())); b.kept[0].oldCover = 'https://evil.example/x.png'; b.kept[0].rec.video = '"><script>'; b.crates[0].color = 'url(x)';
    const { mine } = await kept.restore(b); expect(mine.kept[0].oldCover).toBeNull(); expect(mine.kept[0].rec.video).toBeNull(); expect(mine.crates[0].color).toMatch(/^#[0-9a-f]{6}$/);
  });
  it('goes into a spreadsheet without running anything', async () => {
    const [a] = (await kept.load()).crates, m = await kept.add(a.id, rec(5, { artist: '=HYPERLINK("x")', title: 'A, B', place: 'Zaire' })); const [head, line] = toCsv(m.crates, m.kept).split('\r\n'); expect(head).toContain('BPM'); expect(line).toContain(`"'=HYPERLINK(""x"")","A, B",1971,Zaire,Funk / Soul`);
  });
});
