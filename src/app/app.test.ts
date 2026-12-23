import { beforeEach, describe, expect, it } from 'vitest';
import { DEFAULT_FILTERS, type Crate, type ReleaseCard } from '@shared/types';
import { useApp } from '@/state/app';
import { HistorySync, layers, stepBack, topLayer, watchLayers } from './levels';
import { countSentence, crateNote, failNote, fallbackWiden, historySentence } from './sentences';
import { setShell, useShell } from './shell';
import { route, SHORTCUTS, type Layer, type Press } from './shortcuts';

const card = { id: 1, title: 'T', artist: 'A' } as ReleaseCard;
const crate = (n: number, p: Partial<Crate> = {}): Crate => ({
  digId: 'x', countryId: 'PA', filters: DEFAULT_FILTERS, cards: Array.from({ length: n }, (_, i) => ({ ...card, id: i })), total: n, totalExact: true,
  searched: [], sparse: false, widen: [], pending: false, artists: null, notice: null, fromCache: false, repeats: 0, ...p,
});
const artists = { ...DEFAULT_FILTERS, mode: 'artists' as const };

describe('count sentences', () => {
  it('gives the total and the size of the crate', () => { expect(countSentence(crate(60, { total: 1684, repeats: null }), 'Panama')).toBe('1,684 records released here match. 60 are in this crate, no song twice'); });
  it('says about when near-miss names were counted', () => { expect(countSentence(crate(60, { total: 1684, totalExact: false, repeats: null }), 'Guinea')).toBe('About 1,684 records released here match. 60 are in this crate, no song twice'); });
  it('says how many were left out as repeats', () => {
    expect(countSentence(crate(50, { total: 84, repeats: 34 }), 'Malta')).toBe('84 records released here match. 34 repeat a song, so 50 are in this crate');
    expect(countSentence(crate(1, { total: 2, repeats: 1 }), 'Malta')).toBe('2 records released here match. 1 repeats a song, so 1 is in this crate');
    expect(countSentence(crate(60, { total: 84, repeats: 4 }), 'Malta')).toBe('84 records released here match. 60 are in this crate, no song twice');
  });
  it('is grammatical when small', () => {
    expect(countSentence(crate(1), 'Tuvalu')).toBe('1 record released here matches, and this is it');
    expect(countSentence(crate(2), 'Tuvalu')).toBe('2 records released here match, both in this crate');
    expect(countSentence(crate(9), 'Tuvalu')).toBe('9 records released here match, all in this crate');
    expect(countSentence(crate(0), 'Tuvalu')).toBe('No records released here match');
    expect(countSentence(crate(0, { total: 1 }), 'Tuvalu')).toBe('1 record released here matches. 0 are in this crate, no song twice');
  });
  it('never invents a total', () => { expect(countSentence(crate(12, { total: null }), 'Panama')).toBe('12 records in this crate'); });
  it('talks about artists in artists mode', () => {
    expect(countSentence(crate(43, { filters: artists, total: null, artists: { checked: 20, known: 357 } }), 'Ethiopia')).toBe('43 records by artists from Ethiopia, after checking 20 of 357');
    expect(countSentence(crate(4, { filters: artists, total: null, pending: true, artists: { checked: 6, known: 20 } }), 'Ethiopia')).toBe('4 records by artists from Ethiopia');
  });
  it('names older countries that brought records in', () => {
    const s = [{ name: 'Congo, Democratic Republic of the', total: 300, historical: false }, { name: 'Zaire', total: 1204, historical: true }, { name: 'Belgian Congo', total: 0, historical: true }];
    expect(historySentence(crate(60, { searched: s }))).toBe('Including Zaire 1,204');
    s[2].total = 80;
    expect(historySentence(crate(60, { searched: s }))).toBe('Including Zaire 1,204 and Belgian Congo 80');
    expect(historySentence(crate(60))).toBeNull();
  });
});

describe('crate messages', () => {
  it('is quiet when all is well', () => { expect(crateNote(crate(60), 'Panama', false)).toBeNull(); });
  it('is honest about a sparse crate', () => { expect(crateNote(crate(1, { sparse: true }), 'Tuvalu', false)).toMatchObject({ title: 'Discogs has only 1 record for this search. That is everything there is.', widen: true }); });
  it('does not claim completeness when some are missing', () => { expect(crateNote(crate(5, { sparse: true, total: 9 }), 'Tuvalu', false)?.title).toBe('Discogs has only 9 records for this search.'); });
  it('counts repeats as seen', () => { expect(crateNote(crate(3, { sparse: true, total: 9, repeats: 6 }), 'Tuvalu', false)?.title).toBe('Discogs has only 9 records for this search. 6 repeat a song, so 3 are here.'); });
  it('reports artists progress', () => {
    expect(crateNote(crate(0, { filters: artists, total: null, pending: true, artists: { checked: 6, known: 20 } }), 'Ethiopia', false)).toEqual({ title: 'Checked 6 of 20 artists from Ethiopia so far', progress: { checked: 6, known: 20 } });
    expect(crateNote(crate(0, { filters: artists, total: null, pending: true }), 'Ethiopia', false)?.title).toBe('Looking for artists from Ethiopia');
  });
  it('explains a country Discogs does not know', () => { expect(crateNote(crate(0), 'Micronesia', true)?.title).toBe('Discogs has no releases from Micronesia'); });
  it('tells an empty search from records that failed to load', () => {
    expect(crateNote(crate(0), 'Chad', false)?.title).toBe('Nothing in this crate');
    expect(crateNote(crate(0, { total: 40 }), 'Chad', false)).toMatchObject({ retry: true });
  });
  it('passes on a notice', () => { expect(crateNote(crate(60, { notice: 'Saved copy from 3 December.' }), 'Chad', false)?.title).toBe('Saved copy from 3 December.'); });
  it('has words for every failure', () => {
    for (const code of ['no_token', 'bad_token', 'offline', 'rate_limited', 'upstream', 'not_found', 'bad_request', 'storage'] as const) expect(failNote({ code, message: '' }).title.length).toBeGreaterThan(5);
  });
  it('offers ways out that change something', () => {
    expect(fallbackWiden({ ...DEFAULT_FILTERS, genre: 'Jazz', decade: 1970 }).map((w) => w.label)).toEqual(['Any decade', 'Any genre', 'Artists from here']);
    expect(fallbackWiden(artists).map((w) => w.label)).toEqual(['Released here']);
  });
});

describe('shortcuts', () => {
  const press = (key: string, p: Partial<Press> = {}): Press => ({ key, ctrl: false, meta: false, alt: false, repeat: false, handled: false, focus: 'free', ...p });
  const at = (key: string, layer: Layer, p?: Partial<Press>) => route(press(key, p), layer);
  it('routes by layer', () => {
    expect(at(' ', 'map')).toBe('toggle');
    expect(at('ArrowRight', 'crate')).toBe('right');
    expect(at('ArrowLeft', 'playlist')).toBe('left');
    expect(at('ArrowRight', 'map')).toBeNull();
    expect(at('Enter', 'crate')).toBe('pull');
    expect(at('ArrowUp', 'crate')).toBe('pull');
    expect(at('ArrowDown', 'record')).toBe('back');
    expect(at('ArrowDown', 'crate')).toBeNull();
    expect(at('S', 'record')).toBe('save');
    expect(at('d', 'map')).toBe('dig');
    expect(at('?', 'shelf')).toBe('help');
    expect(at('c', 'crate')).toBeNull();
  });
  it('closes any layer with Esc', () => { for (const l of ['help', 'filters', 'palette', 'save', 'record', 'crate', 'shelf', 'setup'] as Layer[]) expect(at('Escape', l)).toBe('back'); });
  it('stays quiet under a sheet', () => { for (const k of ['s', 'd', ' ', 'ArrowLeft', 'Enter']) expect(at(k, 'save')).toBeNull(); });
  it('ignores typing, except Ctrl+K', () => {
    for (const k of [' ', 's', 'd', 'ArrowLeft', 'Enter', '?', 'Escape']) expect(at(k, 'crate', { focus: 'typing' })).toBeNull();
    expect(at('k', 'crate', { focus: 'typing', ctrl: true })).toBe('search');
    expect(at('K', 'map', { meta: true })).toBe('search');
  });
  it('ignores modifiers', () => { expect(at('s', 'crate', { ctrl: true })).toBeNull(); expect(at('d', 'crate', { alt: true })).toBeNull(); expect(at('ArrowLeft', 'playlist', { alt: true })).toBeNull(); });
  it('leaves Space and Enter to a focused button, and arrows to a slider', () => {
    expect(at(' ', 'crate', { focus: 'button' })).toBeNull();
    expect(at('Enter', 'crate', { focus: 'button' })).toBeNull();
    expect(at('ArrowRight', 'crate', { focus: 'button' })).toBe('right');
    expect(at('ArrowRight', 'crate', { focus: 'slider' })).toBeNull();
    expect(at(' ', 'crate', { focus: 'slider' })).toBe('toggle');
    expect(at('ArrowDown', 'record', { focus: 'choice' })).toBeNull();
  });
  it('respects a key someone else handled, and only repeats flipping', () => {
    expect(at('Escape', 'record', { handled: true })).toBeNull();
    expect(at('ArrowRight', 'crate', { repeat: true })).toBe('right');
    expect(at('d', 'crate', { repeat: true })).toBeNull();
  });
  it('describes every row', () => { for (const r of SHORTCUTS) { expect(r.show.length).toBeGreaterThan(0); expect(r.does).not.toBe(''); } });
});

const reset = () => { useApp.setState({ view: 'map', open: null, saving: null, palette: false, crate: null }); setShell({ help: false, filters: false, setup: false, under: 'map', leaving: false }); };

describe('layers', () => {
  beforeEach(reset);
  it('steps back one at a time', () => {
    const off = watchLayers();
    useApp.setState({ view: 'crate' });
    useApp.setState({ view: 'shelf' });
    useApp.setState({ view: 'playlist', open: { card, from: null, entry: null } });
    setShell({ help: true });
    expect(layers()).toEqual(['map', 'crate', 'shelf', 'playlist', 'record', 'help']);
    const seen: Layer[] = [];
    do seen.push(topLayer()); while (stepBack());
    expect(seen).toEqual(['help', 'record', 'playlist', 'shelf', 'crate', 'map']);
    off();
  });
  it('closes the shelf to the map when it was opened there', () => {
    const off = watchLayers();
    useApp.getState().toShelf();
    stepBack();
    expect(useApp.getState().view).toBe('map');
    expect(useShell.getState().under).toBe('map');
    off();
  });
});

/** Behaves like a browser: go() is asynchronous and fires popstate. */
class FakeHistory {
  list: unknown[]; at: number; onpop: (s: unknown) => void = () => {}; private jobs: (() => void)[] = [];
  constructor(list: unknown[] = [null]) { this.list = list; this.at = list.length - 1; }
  get state() { return this.list[this.at]; }
  pushState(s: unknown) { this.list.splice(this.at + 1); this.list.push(s); this.at++; }
  replaceState(s: unknown) { this.list[this.at] = s; }
  go(n: number) { this.jobs.push(() => { this.at = Math.min(this.list.length - 1, Math.max(0, this.at + n)); this.onpop(this.state); }); }
  settle() { while (this.jobs.length) this.jobs.shift()!(); }
}
describe('browser history', () => {
  const setup = (h = new FakeHistory()) => {
    let depth = 0;
    const sync = new HistorySync(h, 'me', () => depth, () => { if (!depth) return false; depth--; return true; });
    h.onpop = sync.popped;
    return { h, sync, get depth() { return depth; }, set(n: number) { depth = n; sync.update(); } };
  };
  it('Back takes off one level', () => {
    const t = setup();
    t.set(1); t.set(2); expect(t.h.at).toBe(2);
    t.h.go(-1); t.h.settle(); expect(t.depth).toBe(1);
    t.h.go(-1); t.h.settle(); expect(t.depth).toBe(0);
  });
  it('closing in the app walks the history back', () => {
    const t = setup();
    t.set(3); t.set(1); t.h.settle();
    expect([t.h.at, t.depth]).toEqual([1, 1]);
  });
  it('opening again before the browser caught up stays in step', () => {
    const t = setup();
    t.set(2); t.set(0); t.set(1); t.h.settle();
    expect([t.h.at, t.depth]).toEqual([1, 1]);
    t.h.go(-1); t.h.settle();
    expect(t.depth).toBe(0);
  });
  it('Forward changes nothing', () => {
    const t = setup();
    t.set(2); t.h.go(-1); t.h.settle(); t.h.go(1); t.h.settle();
    expect([t.h.at, t.depth]).toEqual([1, 1]);
  });
  it('survives entries left by a reload', () => {
    const t = setup(new FakeHistory([{ crate: 'old', depth: 0 }, { crate: 'old', depth: 1 }]));
    t.set(1); t.h.go(-1); t.h.settle(); expect(t.depth).toBe(0);
    t.h.go(-1); t.h.settle(); expect(t.depth).toBe(0);
    t.set(1); t.h.go(-1); t.h.settle(); expect(t.depth).toBe(0);
  });
});
