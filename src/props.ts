/** Component contract. Each file must export exactly these components with these props. Only the lead edits this file. */
import type { CountryId, Counts, Crate, Entry, Playlist, ReleaseCard, WidenOption } from '@shared/types';
import type { Failure } from '@/state/app';

// B: src/map/index.ts
export type WorldMapProps = {
  selected: CountryId | null; counts: Counts | null; onSelect: (id: CountryId) => void;
  /** true while a crate or shelf covers the map: dim, ignore pointer, stop idle work. Fly so `selected` stays visible in the top third. */
  covered: boolean;
};
export type CountrySearchProps = { open: boolean; counts: Counts | null; onClose: () => void; onSelect: (id: CountryId) => void };

// C: src/crate/index.ts
export type CrateItem =
  | { kind: 'record'; key: string; card: ReleaseCard; /** small line under the title, e.g. track name for a saved track */ sub?: string }
  | { kind: 'divider'; key: string; label: string; color?: string };
export type VinylCrateProps = {
  items: CrateItem[]; index: number; onIndex: (i: number) => void;
  /** Pull the current record out. rect = where its sleeve is on screen. */
  onPull: (card: ReleaseCard, key: string, rect: DOMRect) => void;
  onSave?: (card: ReleaseCard, key: string, rect: DOMRect) => void;
  /** Playlist crates are tinted by their color and can be reordered (drag along the depth or Alt+Arrows). */
  color?: string; onReorder?: (keys: string[]) => void;
  /** Ghost sleeves while loading. */
  loading?: boolean; label: string;
  /** Rendered beside the current sleeve on wide screens, below on phones. Defaults to artist, title, year, original country, rarity sticker. */
  caption?: (item: Extract<CrateItem, { kind: 'record' }>) => React.ReactNode;
  /** What stands beside an empty crate, where the caption would be. */
  aside?: React.ReactNode;
};
/** Group a dig into divider cards by decade, by genre when a decade is chosen, or by year when both are. Pure, tested. */
export type BuildItems = (crate: Crate) => CrateItem[];
/** Pulled-out record: sleeve turns to face me, disc slides out and spins while it plays. Loads its own ReleaseDetail. */
export type RecordViewProps = { card: ReleaseCard; from: DOMRect | null; entry: Entry | null; onClose: () => void };
/** Small closed crate seen from the front: used on the shelf and as save targets. */
export type MiniCrateProps = { playlist: Pick<Playlist, 'name' | 'color' | 'label' | 'count' | 'type'>; covers: (string | null)[]; size?: 'sm' | 'lg' };
/** Imperative: animate a sleeve from one rect into a crate. Resolves when landed; resolves at once with reduced motion. */
export type FlySleeve = (o: { cover: string | null; from: DOMRect; to: DOMRect }) => Promise<void>;
export type SleeveArtProps = { card: Pick<ReleaseCard, 'cover' | 'thumb' | 'title' | 'artist'>; size?: 'thumb' | 'full'; priority?: boolean };

// D: src/playlists/index.ts   (Shelf = all crates, PlaylistView = one crate open, SaveSheet = choose a crate, SampleTools = markers etc. for an entry)
export type SampleToolsProps = { entry: Entry; onChange: (e: Entry) => void };
// D also exports usePlaylists (zustand): { list, load(), create, update, remove (with undo toast), duplicate, reorder, addEntry }

// E: src/filters/index.ts, src/player/index.ts, src/app/App.tsx
export type CrateMessageProps = { crate: Crate | null; error: Failure | null; onWiden: (w: WidenOption) => void; onRetry: () => void };
