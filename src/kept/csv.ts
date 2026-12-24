import { byId } from '@shared/countries';
import { GENRES, type Kept, type MyCrate } from '@shared/types';

/** Excel and Sheets run a cell that starts with one of these as a formula. An apostrophe in front keeps it text. */
const FORMULA = /^[=+\-@\t\r\n＝＋－＠]/;
export const cell = (v: string | number | null | undefined): string => {
  if (v === null || v === undefined) return '';
  if (typeof v === 'number') return String(v);
  const s = FORMULA.test(v) ? `'${v}` : v;
  return /[",;\r\n]/.test(s) || s !== s.trim() ? `"${s.replaceAll('"', '""')}"` : s;
};
const HEAD = ['Crate', 'Artist', 'Title', 'Year', 'Country', 'Genres', 'Format', 'Label', 'Catalog no.', 'BPM', 'Key', 'Note', 'Saved', 'Discogs', 'YouTube'];
/** UTF-8 with BOM and CRLF, so Excel on Windows shows accents. One row per saved record. */
export const toCsv = (crates: MyCrate[], kept: Kept[]): string => `\ufeff${[HEAD, ...crates.flatMap((c) => kept.filter((k) => k.crateId === c.id).map(({ rec: r, ...k }) => [
  c.name, r.artist, r.title, r.year, r.place ?? byId[r.country]?.name, GENRES.filter((_, i) => r.genres >> i & 1).map((g) => g.name).join(', '), r.kind, r.label, r.catno, k.bpm, k.key, k.note.replace(/\s*\n\s*/g, '; '), k.at.slice(0, 10),
  `https://www.discogs.com/release/${r.id}`, r.video ? `https://www.youtube.com/watch?v=${r.video}` : null,
]))].map((r) => r.map(cell).join(',')).join('\r\n')}\r\n`;
