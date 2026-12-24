/** What the parts of the site hand each other. */

/** ISO 3166-1 alpha-2, plus XK for Kosovo. 197 of them, see shared/countries. */
export type CountryId = string;

/** One record. Every value comes from Discogs' public data file. What is missing there is null here, never invented. */
export type Rec = {
  id: number; // Discogs release id, also the address of its page
  artist: string;
  title: string;
  year: number | null;
  country: CountryId;
  /** The country as Discogs writes it, when that is not today's name: "Zaire", "Yugoslavia". */
  place: string | null;
  genres: number; // bits, see GENRES
  label: string | null;
  catno: string | null;
  kind: string | null; // 'LP', '7"', '12"', '10"', 'EP' ...
  /** YouTube id of a video of this record. Its picture is the cover. */
  video: string | null;
  /** Another one, for when the first has been taken down. */
  spare: string | null;
  /** The name to look for, when `artist` names several. */
  by?: string | null;
  /** Where the cover sits in that picture. null = look at the picture and find out. See shared/cover.ts. */
  crop: number | null;
  /** Three colors of the cover, 0xRRGGBB: main, second, accent. null = not known until the picture is there. */
  tones: Tones | null;
};
export type Tones = readonly [main: number, second: number, accent: number];
export type Track = { position: string; title: string; duration: string | null };

/** null means any. `genre` is an index into GENRES, `decade` a value of DECADES. */
export type Filters = { genre: number | null; decade: number | null };

/** One of my crates, and a record in it. */
export type MyCrate = { id: string; name: string; /** '#rrggbb' */ color: string; createdAt: string };
export type Kept = {
  id: string; crateId: string; rec: Rec; at: string;
  /** Free text. A time in it ("1:42 drum break") becomes a link to that moment. */
  note: string;
  bpm: number | null; key: string | null;
  /** Records kept in the first version came with a cover from Discogs. It can be shown in the page, but not in 3D. */
  oldCover: string | null;
};
export type Backup = { app: 'world-crate'; version: 2; exportedAt: string; crates: MyCrate[]; kept: Kept[] };

/** Discogs' fifteen genres, by index. `word` starts the sentence: "Funk & soul from the 1970s in Ghana". `hue` is the color it glows in on the planet. */
export const GENRES: readonly { name: string; word: string; hue: number }[] = [
  { name: 'Funk / Soul', word: 'Funk & soul', hue: 0xf0602c }, { name: 'Jazz', word: 'Jazz', hue: 0x3f86e0 }, { name: 'Latin', word: 'Latin music', hue: 0xe83a5f }, { name: 'Rock', word: 'Rock', hue: 0xc9402c }, { name: 'Reggae', word: 'Reggae', hue: 0x46a84a },
  { name: 'Folk, World, & Country', word: 'Folk & world', hue: 0xdb9a36 }, { name: 'Stage & Screen', word: 'Soundtracks', hue: 0x1fa79c }, { name: 'Hip Hop', word: 'Hip hop', hue: 0xf0c72e }, { name: 'Electronic', word: 'Electronic', hue: 0x46c5e2 }, { name: 'Pop', word: 'Pop', hue: 0xf28a86 },
  { name: 'Blues', word: 'Blues', hue: 0x5a6bd0 }, { name: 'Classical', word: 'Classical', hue: 0xcdbb94 }, { name: 'Brass & Military', word: 'Brass bands', hue: 0xb8863b }, { name: "Children's", word: "Kids' records", hue: 0xa6c63f }, { name: 'Non-Music', word: 'Spoken word', hue: 0x9d958a },
];
/** 0 is everything before 1950, 2000 everything since. */
export const DECADES = [0, 1950, 1960, 1970, 1980, 1990, 2000] as const;
export const decadeOf = (year: number | null): number | null => (year === null ? null : year < 1950 ? 0 : year >= 2000 ? 2000 : Math.floor(year / 10) * 10);
export const words = {
  genre: (g: number | null): string => (g === null ? 'Any music' : GENRES[g].word),
  decade: (d: number | null): string => (d === null ? 'from any year' : d === 0 ? 'from before 1950' : d === 2000 ? 'from 2000 on' : `from the ${d}s`),
};
