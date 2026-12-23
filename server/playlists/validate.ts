/** Every value that reaches the database passes through here. Unknown fields are dropped, wrong ones answer 400 with a plain sentence. */
import {
  PLAYLIST_COLORS, SAMPLE_TAGS,
  type Backup, type Entry, type EntryPatch, type EntryQuery, type Marker, type NewEntry, type Playlist, type PlaylistType, type RarityTier, type ReleaseCard, type SampleStatus, type SampleTag, type Video,
} from '../../shared/types';
import { HttpError } from '../lib/http';

export const bad = (message: string): HttpError => new HttpError(400, 'bad_request', message);
type Obj = Record<string, unknown>;

export const TYPES: readonly PlaylistType[] = ['songs', 'samples'];
export const STATUSES: readonly SampleStatus[] = ['to-chop', 'chopped', 'used'];
const TIERS: readonly RarityTier[] = ['common', 'known', 'uncommon', 'rare', 'ghost'];
const MAX_LIST = 20_000;

export const object = (v: unknown, what: string): Obj => {
  if (typeof v !== 'object' || v === null || Array.isArray(v)) throw bad(`${what} must be an object.`);
  return v as Obj;
};
const text = (v: unknown, what: string, max: number, min = 0): string => {
  if (typeof v !== 'string') throw bad(`${what} must be text.`);
  const s = v.replaceAll('\u0000', '');
  if (s.trim().length < min) throw bad(`${what} cannot be empty.`);
  if (s.length > max) throw bad(`${what} can be at most ${max} characters.`);
  return s;
};
const maybe = <T>(v: unknown, f: (v: unknown) => T): T | null => (v === null || v === undefined ? null : f(v));
const number = (v: unknown, what: string, min: number, max: number): number => {
  if (typeof v !== 'number' || !Number.isFinite(v)) throw bad(`${what} must be a number.`);
  if (v < min || v > max) throw bad(`${what} must be between ${min} and ${max}.`);
  return v;
};
const whole = (v: unknown, what: string, min: number, max: number): number => {
  const n = number(v, what, min, max);
  if (!Number.isInteger(n)) throw bad(`${what} must be a whole number.`);
  return n;
};
const oneOf = <T extends string>(v: unknown, all: readonly T[], what: string): T => {
  if (typeof v !== 'string' || !(all as readonly string[]).includes(v)) throw bad(`${what} must be one of: ${all.join(', ')}.`);
  return v as T;
};
const list = <T>(v: unknown, what: string, max: number, f: (v: unknown, i: number) => T): T[] => {
  if (!Array.isArray(v)) throw bad(`${what} must be a list.`);
  if (v.length > max) throw bad(`${what} can have at most ${max} items.`);
  return v.map(f);
};
const texts = (v: unknown, what: string): string[] => list(v ?? [], what, 200, (x) => text(x, `Each item in ${what}`, 300));
const image = (v: unknown, what: string): string | null => maybe(v, (x) => {
  const s = text(x, what, 4000);
  if (!/^\/(?!\/)/.test(s)) throw bad(`${what} must be a local image address.`);
  return s;
});
export const date = (v: unknown, what: string): string => {
  const s = text(v, what, 40, 1);
  const t = Date.parse(s);
  if (Number.isNaN(t)) throw bad(`${what} is not a date.`);
  return new Date(t).toISOString();
};
export const id = (v: unknown, what: string): string => {
  const s = text(v, what, 80, 1);
  if (!/^[\w-]+$/.test(s)) throw bad(`${what} is not valid.`);
  return s;
};

// ---------- Playlists ----------
type PlaylistFields = Pick<Playlist, 'name' | 'type' | 'color' | 'label'>;
const color = (v: unknown, strict: boolean): string => {
  const c = text(v, 'Color', 7).toLowerCase();
  if (strict ? !(PLAYLIST_COLORS as readonly string[]).includes(c) : !/^#[0-9a-f]{6}$/.test(c)) throw bad('Color must be one of the crate colors.');
  return c;
};
const FIELDS: { [K in keyof PlaylistFields]: (v: unknown) => PlaylistFields[K] } = {
  name: (v) => text(v, 'Name', 80, 1).trim(),
  type: (v) => oneOf(v, TYPES, 'Type'),
  color: (v) => color(v, true),
  label: (v) => text(v, 'Label', 24).trim(),
};
export const newPlaylist = (body: unknown): PlaylistFields => {
  const b = object(body, 'The crate');
  return { name: FIELDS.name(b.name), type: FIELDS.type(b.type), color: FIELDS.color(b.color), label: FIELDS.label(b.label ?? '') };
};
export const playlistPatch = (body: unknown): Partial<PlaylistFields> => {
  const b = object(body, 'The change'), out: Partial<PlaylistFields> = {};
  if (b.name !== undefined) out.name = FIELDS.name(b.name);
  if (b.type !== undefined) out.type = FIELDS.type(b.type);
  if (b.color !== undefined) out.color = FIELDS.color(b.color);
  if (b.label !== undefined) out.label = FIELDS.label(b.label);
  if (!Object.keys(out).length) throw bad('Nothing to change.');
  return out;
};
export const ids = (body: unknown): string[] => {
  const all = list(object(body, 'The order').ids, 'The order', MAX_LIST, (x) => id(x, 'Each id in the order'));
  if (new Set(all).size !== all.length) throw bad('The order lists the same id twice.');
  return all;
};

// ---------- Entries ----------
export const release = (v: unknown): ReleaseCard => {
  const r = object(v, 'The record'), y = object(r.rarity, 'Rarity');
  return {
    id: whole(r.id, 'Record id', 1, Number.MAX_SAFE_INTEGER),
    title: text(r.title, 'Title', 1000), artist: text(r.artist, 'Artist', 1000),
    year: maybe(r.year, (x) => whole(x, 'Year', 0, 3000)),
    country: text(r.country, 'Country', 200), countryId: maybe(r.countryId, (x) => text(x, 'Country id', 8)),
    genres: texts(r.genres, 'genres'), styles: texts(r.styles, 'styles'), formats: texts(r.formats, 'formats'),
    label: maybe(r.label, (x) => text(x, 'Record label', 500)), catno: maybe(r.catno, (x) => text(x, 'Catalog number', 300)),
    thumb: image(r.thumb, 'Thumbnail'), cover: image(r.cover, 'Cover'),
    rarity: {
      have: whole(y.have, 'Have count', 0, 1e9), want: whole(y.want, 'Want count', 0, 1e9), score: number(y.score, 'Rarity score', 0, 100),
      tier: oneOf(y.tier, TIERS, 'Rarity tier'), label: text(y.label, 'Rarity label', 100),
    },
  };
};
const track = (v: unknown): Entry['track'] => maybe(v, (x) => {
  const t = object(x, 'The track');
  const key = text(t.key, 'Track key', 40, 1);
  if (key === '*') throw bad('To save the whole record, send no track.');
  return { key, position: text(t.position ?? '', 'Track position', 40), title: text(t.title, 'Track title', 1000), duration: maybe(t.duration, (d) => text(d, 'Track duration', 20)) };
});
export const youtubeId = (v: unknown): string => {
  if (typeof v !== 'string' || !/^[\w-]{11}$/.test(v)) throw bad('That is not a YouTube video id.');
  return v;
};
export const video = (v: unknown): Video | null => maybe(v, (x) => {
  const o = object(x, 'The video');
  return { youtubeId: youtubeId(o.youtubeId), title: text(o.title ?? '', 'Video title', 500), seconds: maybe(o.seconds, (s) => number(s, 'Video length', 0, 1e6)) };
});
export const markers = (v: unknown): Marker[] => {
  const all = list(v, 'Markers', 500, (x) => {
    const m = object(x, 'Each marker');
    return { id: id(m.id, 'Marker id'), seconds: Math.round(number(m.seconds, 'Marker time', 0, 360_000) * 100) / 100, note: text(m.note ?? '', 'Marker note', 500) };
  });
  if (new Set(all.map((m) => m.id)).size !== all.length) throw bad('Two markers have the same id.');
  return all.sort((a, b) => a.seconds - b.seconds);
};
const FLATS: Record<string, string> = { Db: 'C#', Eb: 'D#', Gb: 'F#', Ab: 'G#', Bb: 'A#' };
/** 24 keys, stored with sharps. Flats are accepted and turned into the same note. */
export const musicalKey = (v: unknown): string => {
  const m = typeof v === 'string' ? /^([A-G][#b]?)(m?)$/.exec(v.trim()) : null;
  const note = m && (FLATS[m[1]] ?? m[1]);
  if (!m || !note || !/^(C|C#|D|D#|E|F|F#|G|G#|A|A#|B)$/.test(note)) throw bad('Key must look like C, F# or Am.');
  return note + m[2];
};
export const BPM_MIN = 20, BPM_MAX = 400;
const bpm = (v: unknown): number => Math.round(number(v, 'BPM', BPM_MIN, BPM_MAX) * 100) / 100;
const tags = (v: unknown): SampleTag[] => {
  const got = new Set(list(v, 'Tags', 50, (x) => oneOf(x, SAMPLE_TAGS, 'Tag')));
  return SAMPLE_TAGS.filter((t) => got.has(t));
};
const note = (v: unknown): string => text(v, 'Note', 5000);

export type EntryFields = Omit<Entry, 'id' | 'playlistId' | 'position' | 'addedAt'>;
export const newEntry = (body: unknown): EntryFields => {
  const b = object(body, 'The entry') as Obj & Partial<Record<keyof NewEntry, unknown>>;
  return {
    release: release(b.release), track: track(b.track), video: video(b.video), note: note(b.note ?? ''), markers: markers(b.markers ?? []),
    bpm: maybe(b.bpm, bpm), musicalKey: maybe(b.musicalKey, musicalKey), tags: tags(b.tags ?? []), status: oneOf(b.status ?? 'to-chop', STATUSES, 'Status'),
  };
};
export const entryPatch = (body: unknown): EntryPatch => {
  const b = object(body, 'The change'), out: EntryPatch = {};
  if (b.note !== undefined) out.note = note(b.note);
  if (b.markers !== undefined) out.markers = markers(b.markers);
  if (b.bpm !== undefined) out.bpm = maybe(b.bpm, bpm);
  if (b.musicalKey !== undefined) out.musicalKey = maybe(b.musicalKey, musicalKey);
  if (b.tags !== undefined) out.tags = tags(b.tags);
  if (b.status !== undefined) out.status = oneOf(b.status, STATUSES, 'Status');
  if (b.video !== undefined) out.video = video(b.video);
  if (b.playlistId !== undefined) out.playlistId = id(b.playlistId, 'Crate id');
  if (!Object.keys(out).length) throw bad('Nothing to change.');
  return out;
};

export const entryQuery = (query: Record<string, unknown>): EntryQuery => {
  const get = (k: string): string | undefined => {
    const v = query[k];
    if (v === undefined || v === '') return undefined;
    if (typeof v !== 'string') throw bad(`Send ${k} only once.`);
    return v;
  };
  const num = (k: string, what: string): number | undefined => {
    const v = get(k);
    return v === undefined ? undefined : number(/^\d+(\.\d+)?$/.test(v) ? Number(v) : NaN, what, 0, 1000);
  };
  const out: EntryQuery = {};
  const q = get('q'), type = get('type'), status = get('status'), tag = get('tag'), key = get('key'), playlistId = get('playlistId');
  if (q !== undefined) out.q = text(q, 'Search', 300);
  if (type !== undefined) out.type = oneOf(type, TYPES, 'Type');
  if (status !== undefined) out.status = oneOf(status, STATUSES, 'Status');
  if (tag !== undefined) out.tag = oneOf(tag, SAMPLE_TAGS, 'Tag');
  if (key !== undefined) out.key = musicalKey(key);
  if (playlistId !== undefined) out.playlistId = id(playlistId, 'Crate id');
  const lo = num('bpmMin', 'Lowest BPM'), hi = num('bpmMax', 'Highest BPM');
  if (lo !== undefined) out.bpmMin = lo;
  if (hi !== undefined) out.bpmMax = hi;
  if (lo !== undefined && hi !== undefined && lo > hi) throw bad('The lowest BPM is higher than the highest.');
  return out;
};

// ---------- Backup file ----------
/** Checks the whole file. Throws before anything is touched, and says where the problem is. */
export const backup = (body: unknown): Backup => {
  const b = object(body, 'The backup');
  if (b.app !== 'world-crate') throw bad('This is not a World Crate backup file.');
  if (b.version !== 1) throw bad('This backup was made by a different version and cannot be read.');
  const at = <T>(where: string, f: () => T): T => { try { return f(); } catch (e) { throw e instanceof HttpError ? bad(`${where}: ${e.message}`) : e; } };
  const seen = new Set<string>();
  const once = (key: string, what: string): string => { if (seen.has(key)) throw bad(`The same ${what} appears twice.`); seen.add(key); return key; };
  const playlists = list(b.playlists, 'Crates in the backup', MAX_LIST, (v, i) => at(`Crate ${i + 1}`, (): Playlist => {
    const p = object(v, 'It'), pid = id(p.id, 'Id');
    once(`p:${pid}`, 'crate');
    return {
      id: pid, name: FIELDS.name(p.name), type: FIELDS.type(p.type), color: color(p.color, false), label: FIELDS.label(p.label), position: number(p.position, 'Position', -1e9, 1e9),
      count: 0, createdAt: date(p.createdAt, 'Created date'), updatedAt: date(p.updatedAt, 'Updated date'),
    };
  }));
  const entries = list(b.entries, 'Records in the backup', 200_000, (v, i) => at(`Record ${i + 1}`, (): Entry => {
    const e = object(v, 'It'), eid = id(e.id, 'Id'), playlistId = id(e.playlistId, 'Crate id');
    once(`e:${eid}`, 'record');
    if (!seen.has(`p:${playlistId}`)) throw bad('It belongs to a crate that is not in the file.');
    return { id: eid, playlistId, position: number(e.position, 'Position', -1e9, 1e9), addedAt: date(e.addedAt, 'Added date'), ...newEntry(e) };
  }));
  const videos = list(b.videos ?? [], 'Videos in the backup', 200_000, (v, i) => at(`Video ${i + 1}`, () => {
    const o = object(v, 'It'), releaseId = whole(o.releaseId, 'Record id', 1, Number.MAX_SAFE_INTEGER), trackKey = text(o.trackKey, 'Track key', 40, 1), vid = video(o.video);
    if (!vid) throw bad('The video is missing.');
    once(`v:${releaseId}:${trackKey}`, 'video');
    return { releaseId, trackKey, video: vid };
  }));
  return { app: 'world-crate', version: 1, exportedAt: date(b.exportedAt, 'Backup date'), playlists, entries, videos };
};
