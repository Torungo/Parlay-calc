/** What the site says, worked out from the data. What is not known is left out. */
import { byId } from '@shared/countries';
import { GENRES, words, type CountryId, type Filters, type Rec, type Track } from '@shared/types';

const THE = new Set('AE BS CF DO FO GB GM KM MH MV NL PH SB SC US'.split(' '));
export const inPlace = (id: CountryId): string => `in ${THE.has(id) ? 'the ' : ''}${byId[id].name}`;
/** The sentence: what I am looking for. */
export const sentence = (f: Filters, place: CountryId | null): [string, string, string] => [words.genre(f.genre), words.decade(f.decade), place ? inPlace(place) : 'anywhere'];
/** The same sentence when there is nothing: "No jazz from the 1970s in Tuvalu". */
export const nothing = (f: Filters, place: CountryId): [string, string, string] => {
  const w = f.genre === null ? 'records' : GENRES[f.genre].word; return [`No ${w.startsWith('Latin') ? w : w[0].toLowerCase() + w.slice(1)}`, words.decade(f.decade), inPlace(place)];
};
/** Artist, title, and where and when it came out. */
export const voiceOf = (r: Rec): string[] => [r.artist, r.title, [r.place ?? byId[r.country]?.name, r.year].filter(Boolean).join(' ')].map((s) => s.trim()).filter(Boolean);

const KINDS: Record<string, string> = { '7"': '7-inch', '10"': '10-inch', '12"': '12-inch' };
/** "LP on Loyola Records, LPS 1234", as much of it as there is. */
export function pressing(r: Rec): string {
  const kind = r.kind ? KINDS[r.kind] ?? r.kind : null, no = r.catno && !/^none$/i.test(r.catno) ? r.catno : null;
  return [kind && r.label ? `${kind} on ${r.label}` : kind ?? r.label, no].filter(Boolean).join(', ');
}
export const genresOf = (r: Rec): string => GENRES.filter((_, i) => r.genres >> i & 1).map((g, i) => (i && !g.word.startsWith('Latin') ? g.word[0].toLowerCase() + g.word.slice(1) : g.word)).join(', ');

const NUM = new Intl.NumberFormat('en');
export const num = (n: number): string => NUM.format(n);
export const some = (n: number, one: string, many = `${one}s`): string => `${n === 0 ? 'No' : num(n)} ${n === 1 ? one : many}`;

/** The sides of a record, from "A1", "B2". Anything else ("1", "2-04") counts as one side. */
export function sidesOf(tracks: readonly Track[]): Track[][] {
  const out: Track[][] = []; let was: string | null = null;
  for (const t of tracks) { const side = /^([A-Z]{1,2})\d*[a-z]?$/.exec(t.position)?.[1] ?? ''; if (side !== was || !out.length) out.push([]); was = side; out[out.length - 1].push(t); }
  return out;
}
/** Two columns, like the two sides of a sleeve's back: whole sides where there are any, otherwise half and half. */
export function columnsOf(tracks: readonly Track[]): [Track[], Track[]] {
  const s = sidesOf(tracks), half = Math.ceil(tracks.length / 2); if (s.length < 2) return [tracks.slice(0, half), tracks.slice(half)];
  const mid = Math.ceil(s.length / 2); return [s.slice(0, mid).flat(), s.slice(mid).flat()];
}

export type Moment = { seconds: number; time: string; text: string };
/** The times in a note, with what I wrote behind each: "1:42 drum break, 2:10 bass". */
export function momentsIn(note: string): Moment[] {
  const out: Moment[] = [];
  for (const row of note.split('\n')) {
    const at = [...row.matchAll(/(?<![\d:.])(?:(\d{1,2}):([0-5]\d)|(\d{1,3})):([0-5]\d)(?![\d:])/g)];
    at.forEach((m, i) => out.push({ seconds: Number(m[1] ?? 0) * 3600 + Number(m[2] ?? m[3]) * 60 + Number(m[4]), time: m[0], text: row.slice(m.index + m[0].length, at[i + 1]?.index).replace(/^[\s,;:.)-]+|[\s,;(-]+$/g, '') }));
  }
  return out;
}
/** Beats per minute from the moments I tapped, in milliseconds. A pause of two seconds starts over. */
export function tempoOf(taps: readonly number[]): number | null {
  let from = taps.length - 1; while (from > 0 && taps[from] - taps[from - 1] < 2000) from--;
  const t = taps.slice(from).slice(-12); return t.length < 3 ? null : Math.round(60_000 / ((t[t.length - 1] - t[0]) / (t.length - 1)));
}
