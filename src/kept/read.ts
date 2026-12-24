/** Everything that comes from a file passes through here. Unknown fields are dropped, and anything that is not right is refused with a plain sentence. */
import type { Backup, Kept, MyCrate, Rec, Tones } from '@shared/types';
import { fromOldRows } from './old';

const no = (why: string): never => { throw new Error(why); };
type Obj = Record<string, unknown>;
const obj = (v: unknown, what: string): Obj => (typeof v === 'object' && v !== null && !Array.isArray(v) ? v as Obj : no(`${what} is not right in this file.`));
const text = (v: unknown, what: string, max = 600): string => (typeof v === 'string' && v.length <= max ? v : no(`${what} is not right in this file.`));
const textOr = (v: unknown, max = 600): string | null => (typeof v === 'string' && v && v.length <= max ? v : null);
const int = (v: unknown, lo: number, hi: number): number | null => (typeof v === 'number' && Number.isInteger(v) && v >= lo && v <= hi ? v : null);
const id = (v: unknown, what: string): string => (typeof v === 'string' && /^[\w-]{1,80}$/.test(v) ? v : no(`${what} is not right in this file.`));
const date = (v: unknown): string => { const t = Date.parse(String(v)); return new Date(Number.isNaN(t) ? Date.now() : t).toISOString(); };
export const COLOR = /^#[0-9a-f]{6}$/;

/** Covers only ever come from Discogs' own picture host. */
export const oldCover = (v: unknown): string | null => {
  if (typeof v !== 'string') return null;
  const old = /^\/api\/img\?u=([^&]+)$/.exec(v); // how the version that ran on my computer wrote them
  try { const u = new URL(old ? decodeURIComponent(old[1]) : v); return u.protocol === 'https:' && /^(i|img)\.discogs\.com$/.test(u.hostname) ? u.href : null; } catch { return null; }
};
const video = (v: unknown): string | null => (typeof v === 'string' && /^[\w-]{11}$/.test(v) ? v : null);
export function rec(v: unknown): Rec {
  const r = obj(v, 'A record'), tones = Array.isArray(r.tones) && r.tones.length === 3 && r.tones.every((t) => int(t, 0, 0xffffff) !== null) ? r.tones as unknown as Tones : null;
  return {
    id: int(r.id, 1, 1e12) ?? no('A record has no number in this file.'), artist: text(r.artist, 'An artist'), title: text(r.title, 'A title'), year: int(r.year, 1850, 2100), country: typeof r.country === 'string' && /^[A-Z]{2}$/.test(r.country) ? r.country : '',
    place: textOr(r.place, 120), genres: int(r.genres, 0, 0x7fff) ?? 0, label: textOr(r.label), catno: textOr(r.catno, 200), kind: textOr(r.kind, 60), video: video(r.video), spare: video(r.spare), by: textOr(r.by), crop: int(r.crop, 0, 1e9), tones,
  };
}
export const crate = (v: unknown): MyCrate => { const c = obj(v, 'A crate'); return { id: id(c.id, 'A crate'), name: text(c.name, 'The name of a crate', 80).trim() || 'Crate', color: typeof c.color === 'string' && COLOR.test(c.color) ? c.color : '#c2602f', createdAt: date(c.createdAt) }; };
export const keptRow = (v: unknown): Kept => {
  const k = obj(v, 'A saved record'), bpm = typeof k.bpm === 'number' && k.bpm >= 20 && k.bpm <= 400 ? Math.round(k.bpm * 10) / 10 : null;
  return { id: id(k.id, 'A saved record'), crateId: id(k.crateId, 'A saved record'), rec: rec(k.rec), at: date(k.at), note: typeof k.note === 'string' ? k.note.slice(0, 4000) : '', bpm, key: textOr(k.key, 12), oldCover: oldCover(k.oldCover) };
};
/** Reads a backup of this version or of the first one. */
export function backup(v: unknown): Pick<Backup, 'crates' | 'kept' | 'exportedAt'> {
  const b = obj(v, 'The backup');
  if (b.app !== 'world-crate') no('This is not a World Crate backup.');
  if (b.version === 1) return { ...fromOldRows(b.playlists, b.entries), exportedAt: date(b.exportedAt) };
  if (b.version !== 2) no('This backup is from a newer version of the site.');
  if (!Array.isArray(b.crates) || !Array.isArray(b.kept) || b.crates.length > 5000 || b.kept.length > 200_000) no('This backup is not complete.');
  const crates = (b.crates as unknown[]).map(crate), ids = new Set(crates.map((c) => c.id)), kept = (b.kept as unknown[]).map(keptRow);
  if (ids.size !== crates.length || new Set(kept.map((k) => k.id)).size !== kept.length || kept.some((k) => !ids.has(k.crateId))) no('This backup is not complete.');
  return { crates, kept, exportedAt: date(b.exportedAt) };
}
