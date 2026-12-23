/** THE CONTRACT. Shared by server and client. Only the lead edits this file. */

/** ISO 3166-1 alpha-2, plus XK for Kosovo. 197 of them, see shared/countries. */
export type CountryId = string;

export type Mode = 'released' | 'artists'; // "Released here" | "Artists from here"

export type Filters = {
  genre: string | null; // exact Discogs genre, e.g. "Funk / Soul"
  style: string | null; // exact Discogs style, e.g. "Cumbia"
  decade: number | null; // 1970 means 1970-1979
  mode: Mode;
  /** 0 = "Well known", 100 = "Almost nobody has this". 50 = no preference. */
  rarity: number;
};

export type RarityTier = 'common' | 'known' | 'uncommon' | 'rare' | 'ghost' | 'unknown';
/** have/want are null when Discogs sent no owner counts. That is "unknown", never zero. */
export type Rarity = { have: number | null; want: number | null; score: number /* 0..100, higher = rarer; 50 when unknown */; tier: RarityTier; label: string /* "Almost nobody has this" */ };

/** One sleeve in a crate. Every value comes from Discogs; missing data is null, never invented. */
export type ReleaseCard = {
  id: number; // Discogs release id
  title: string;
  artist: string; // Discogs disambiguation numbers "(2)" removed for display
  year: number | null;
  /** Exact Discogs country text on the record, e.g. "Zaire". Always means where it was RELEASED. */
  country: string;
  countryId: CountryId | null;
  genres: string[];
  styles: string[];
  formats: string[];
  label: string | null;
  catno: string | null;
  thumb: string | null; // already a local /api/img?u=... URL
  cover: string | null; // same
  rarity: Rarity;
};

export type Track = {
  /** Stable within a release: index in the flattened tracklist, as a string. Used for saved videos and playlist entries. */
  key: string;
  position: string; // "A1"
  title: string;
  duration: string | null; // "4:31"
  artist: string | null; // only when it differs from the release artist
  credits: Credit[];
  heading: boolean; // section headings are not playable
};
export type Credit = { name: string; role: string };
export type Video = { youtubeId: string; title: string; seconds: number | null };

export type ReleaseDetail = ReleaseCard & {
  tracks: Track[];
  credits: Credit[];
  labels: { name: string; catno: string | null }[];
  images: { url: string; type: 'primary' | 'secondary'; width: number; height: number }[];
  videos: Video[];
  /** trackKey -> video. Best title match from `videos`, overridden by anything I pasted. "*" = whole record. */
  trackVideos: Record<string, { video: Video; source: 'discogs' | 'pasted' }>;
  notes: string | null;
  discogsUrl: string;
  /** Set when this is an old saved copy because Discogs could not be reached. */
  notice: string | null;
  /** Vinyl color words found in format text ("Red", "Marbled"), if any. */
  vinyl: string | null;
};

export type WidenOption = {
  id: string;
  label: string; // "Any decade"
  /** Merge into the current filters / country and dig again. */
  patch: Partial<Filters> & { country?: CountryId };
  /** Known number of records, when we already have it cached. Never estimated. */
  total: number | null;
};

export type Crate = {
  digId: string;
  countryId: CountryId;
  filters: Filters;
  cards: ReleaseCard[]; // up to 60, each dig is a different sample
  /** How many records match in total on Discogs. null while unknown (artists mode). */
  total: number | null;
  /** False when Discogs also counted near-miss country names, so show "about". */
  totalExact: boolean;
  /** Discogs country names that were searched, current first. */
  searched: { name: string; total: number; historical: boolean }[];
  /** Fewer than 12 records exist for this search. Say so and offer `widen`. */
  sparse: boolean;
  widen: WidenOption[];
  /** Artists mode fills up over several seconds. Poll GET /api/dig/:digId until false. */
  pending: boolean;
  /** Artists mode: how many artists from the country have been looked up so far. */
  artists: { checked: number; known: number } | null;
  /** Human sentence when something was limited or skipped ("MusicBrainz is busy, so 9 of 20 artists were checked"). */
  notice: string | null;
  fromCache: boolean;
};

export type Counts = {
  /** null = not counted yet. 0 = really zero. Records from the country's own names only: shared former states (USSR...) are left out here and disclosed in the crate. */
  counts: Record<CountryId, number | null>;
  done: number;
  total: number;
  /** ISO date when `counts` are the bundled Discogs totals (only for no filters at all). */
  baselineDate: string | null;
};

export type Status = {
  token: boolean; // is DISCOGS_TOKEN present
  tokenValid: boolean | null; // null = not tried yet
  discogs: { ok: boolean | null; limit: number; remaining: number | null; queued: number; error: string | null };
  musicbrainz: { ok: boolean | null; queued: number; error: string | null };
};

// ---------- Playlists ----------
export type PlaylistType = 'songs' | 'samples';
export type Playlist = {
  id: string; name: string; type: PlaylistType;
  color: string; // hex from PLAYLIST_COLORS
  label: string; // short text on the divider tab, e.g. "DRUMS"
  position: number; count: number; createdAt: string; updatedAt: string;
};
export const PLAYLIST_COLORS = ['#ff6a2c', '#e8c33c', '#7fb069', '#4fa3a5', '#5b8def', '#c86fc9', '#d94f4f', '#d8d2c4'] as const;

export const SAMPLE_TAGS = ['drums', 'bass', 'vocal', 'keys', 'strings', 'horns', 'texture'] as const;
export type SampleTag = (typeof SAMPLE_TAGS)[number];
export type SampleStatus = 'to-chop' | 'chopped' | 'used';
export type Marker = { id: string; seconds: number; note: string };

export type Entry = {
  id: string; playlistId: string; position: number; addedAt: string;
  release: ReleaseCard; // snapshot, so playlists work offline
  /** null = the whole record was saved. */
  track: { key: string; position: string; title: string; duration: string | null } | null;
  video: Video | null;
  note: string;
  // Samples playlists only; empty values for songs
  markers: Marker[];
  bpm: number | null;
  musicalKey: string | null; // "Am", "F#"
  tags: SampleTag[];
  status: SampleStatus;
};
export type NewEntry = Pick<Entry, 'release' | 'track' | 'video'> & Partial<Pick<Entry, 'note' | 'markers' | 'bpm' | 'musicalKey' | 'tags' | 'status'>>;
export type EntryPatch = Partial<Pick<Entry, 'note' | 'markers' | 'bpm' | 'musicalKey' | 'tags' | 'status' | 'video' | 'playlistId'>>;
export type EntryQuery = { q?: string; type?: PlaylistType; status?: SampleStatus; tag?: SampleTag; key?: string; bpmMin?: number; bpmMax?: number; playlistId?: string };
export type Backup = { app: 'world-crate'; version: 1; exportedAt: string; playlists: Playlist[]; entries: Entry[]; videos: { releaseId: number; trackKey: string; video: Video }[] };

export type ApiError = { error: { code: 'no_token' | 'bad_token' | 'offline' | 'rate_limited' | 'upstream' | 'not_found' | 'bad_request'; message: string } };

export const GENRES = ['Blues', 'Brass & Military', "Children's", 'Classical', 'Electronic', 'Folk, World, & Country', 'Funk / Soul', 'Hip Hop', 'Jazz', 'Latin', 'Non-Music', 'Pop', 'Reggae', 'Rock', 'Stage & Screen'] as const;
export const DECADES = [1900, 1910, 1920, 1930, 1940, 1950, 1960, 1970, 1980, 1990, 2000, 2010, 2020] as const;
export const DEFAULT_FILTERS: Filters = { genre: null, style: null, decade: null, mode: 'released', rarity: 50 };
