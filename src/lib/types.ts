import type { Joint, Summary } from './engine/joint';
import type { Factor } from './ratings/nfl';

export type League = 'nfl' | 'nba';
export type BookId = 'draftkings' | 'fanduel';
export const BOOK_NAME: Record<BookId, string> = { draftkings: 'DraftKings', fanduel: 'FanDuel' };

export type Team = { id: string; abbr: string; name: string; short: string; color: string; alt: string; record?: string };
export type GameStatus = 'pre' | 'live' | 'final' | 'postponed';

export type Game = {
  id: string;
  league: League;
  start: string;
  status: GameStatus;
  detail: string;
  period: number;
  clock: string;
  /** Seconds left in the current period. */
  clockSecs: number;
  home: Team;
  away: Team;
  homeScore: number | null;
  awayScore: number | null;
  neutral: boolean;
  playoffs: boolean;
  preseason: boolean;
  exhibition: boolean;
  venue: string;
  city: string;
  indoor: boolean;
  season: number;
  week: number | null;
  /** NFL live situation */
  possession?: 'home' | 'away' | null;
  yardsToEndzone?: number | null;
  down?: number | null;
  situation?: string | null;
};

/** American odds from one sportsbook. `line` in spread is the home handicap. */
export type BookOdds = {
  book: BookId;
  asOf: string;
  source: 'ESPN' | 'The Odds API';
  ml: { home: number; away: number } | null;
  spread: { line: number; home: number; away: number } | null;
  total: { line: number; over: number; under: number } | null;
};

/** Model, market and blended win probability of one side, pushes removed. */
export type Triple = { model: number; market: number | null; final: number; push: number };
export type Priced = { ml: Triple; spread: Triple | null; total: Triple | null };
export type Weights = { ml: number; spread: number; total: number };

export type Injury = { name: string; pos: string; status: string; note: string; counted: number };

/** What the engine needs to restart from a live score. */
export type LiveBase =
  | { league: 'nfl'; zHome: number; zAway: number; sd: number; playoffs: boolean }
  | { league: 'nba'; pace: number; pppHome: number; pppAway: number; playoffs: boolean };

export type GameSim = {
  id: string;
  seed: number;
  simulatedAt: string;
  inputsHash: string;
  modelHome: number;
  modelAway: number;
  factors: Factor[];
  notes: string[];
  injuries: { home: Injury[]; away: Injury[]; asOf: string | null };
  summary: Summary;
  joint: Joint;
  live: LiveBase;
};

/** Light version used on the home page and in the parlay builder. */
export type GameCard = Game & {
  odds: Partial<Record<BookId, BookOdds>>;
  priced: Partial<Record<BookId, Priced>>;
  sim: null | {
    simulatedAt: string;
    homeWin: number; awayWin: number; tie: number;
    projHome: number; projAway: number;
    seed: number;
    live: LiveBase;
    /** Margin distribution in 3-point bins (home minus away), for the small chart on the card. */
    spark: { lo: number; step: number; counts: number[] };
  };
  why?: string | null;
};

export type Feed = { name: string; ok: boolean; at: string | null; note?: string };
export type Index = {
  updatedAt: string;
  games: GameCard[];
  weights: Record<League, Weights>;
  feeds: Feed[];
  credits: { remaining: number | null; asOf: string | null; enabled: boolean };
};

export type Grade = 'hit' | 'miss' | 'push';
export type LedgerEntry = {
  id: string; league: League; season: number; start: string;
  home: { abbr: string; color: string; alt: string }; away: { abbr: string; color: string; alt: string };
  madeAt: string;
  frozen: boolean;
  projHome: number; projAway: number;
  odds: BookOdds | null;
  /** Probability for the home side / over. */
  ml: Triple; spread: Triple | null; total: Triple | null;
  result: null | { home: number; away: number; gradedAt: string; winner: Grade; spread: Grade | null; total: Grade | null };
};
