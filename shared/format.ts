/** How the collection is written to disk. One small file with all the counts, and one file per country, loaded when I go there. */
import { DECADES, type CountryId, type Rec, type Tones, type Track } from './types';

/** `cells`: how many records there are, by genre and decade. Row 0 is any genre, row g + 1 is genre g; column 0 is any year, column d + 1 is DECADES[d]. */
export type CollectionIndex = {
  source: string; // "Discogs data, 1 December 2026"
  made: string; // date
  countries: Record<CountryId, { cells: number[]; /** the color of the music it is known for */ hue: number | null }>;
};
export const COLUMNS = DECADES.length + 1;
export const cell = (genre: number | null, decade: number | null): number => (genre === null ? 0 : genre + 1) * COLUMNS + (decade === null ? 0 : DECADES.indexOf(decade as never) + 1);

/** Columns instead of rows: the same words stand next to each other, so the file gets half as large. The best records come first. */
export type CountryFile = {
  id: number[]; artist: string[]; title: string[]; year: (number | 0)[]; place: (string | 0)[]; genres: number[];
  label: (string | 0)[]; catno: (string | 0)[]; kind: (string | 0)[]; video: (string | 0)[]; spare?: (string | 0)[]; by?: (string | 0)[];
  /** Only there when somebody has already looked at the pictures. Otherwise the page finds out by itself. */
  crop?: (number | null)[]; tones?: (Tones | 0)[];
};
export function readCountry(country: CountryId, f: CountryFile): Rec[] {
  return f.id.map((id, i) => ({
    id, country, artist: f.artist[i], title: f.title[i], year: f.year[i] || null, place: f.place[i] || null, genres: f.genres[i],
    label: f.label[i] || null, catno: f.catno[i] || null, kind: f.kind[i] || null, video: f.video[i] || null, spare: f.spare?.[i] || null, by: f.by?.[i] || null, crop: f.crop?.[i] ?? null, tones: f.tones?.[i] || null,
  }));
}
export function writeCountry(recs: readonly Rec[]): CountryFile {
  const pick = <T>(f: (r: Rec) => T): T[] => recs.map(f), looked = recs.some((r) => r.crop !== null || r.tones);
  return {
    id: pick((r) => r.id), artist: pick((r) => r.artist), title: pick((r) => r.title), year: pick((r) => r.year ?? 0), place: pick((r) => r.place ?? 0), genres: pick((r) => r.genres),
    label: pick((r) => r.label ?? 0), catno: pick((r) => r.catno ?? 0), kind: pick((r) => r.kind ?? 0), video: pick((r) => r.video ?? 0), spare: pick((r) => r.spare ?? 0), by: pick((r) => r.by ?? 0),
    ...(looked ? { crop: pick((r) => r.crop), tones: pick((r) => r.tones ?? 0) } : {}),
  };
}
/** Track lists are in a file of their own, by record id, because they are only needed when a record is pulled out. "A1|Carmen|2:41" */
export type TracksFile = Record<string, string[]>;
export const readTracks = (rows: readonly string[]): Track[] => rows.map((r) => { const [position, title, duration] = r.split('|'); return { position, title, duration: duration || null }; });
