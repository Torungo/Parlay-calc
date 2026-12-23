import { settle, type Selection } from './engine/joint';
import type { Grade, LedgerEntry } from './types';

export const toGrade = (r: 1 | 0 | -1): Grade => (r > 0 ? 'hit' : r < 0 ? 'miss' : 'push');
export const gradePick = (s: Selection, home: number, away: number): Grade => toGrade(settle(s, home, away));

/** The side the frozen prediction favoured in each market. */
export function picksOf(e: Pick<LedgerEntry, 'ml' | 'spread' | 'total' | 'odds'>): { ml: Selection; spread: Selection | null; total: Selection | null } {
  const o = e.odds;
  return {
    ml: { market: 'ml', side: e.ml.final >= 0.5 ? 'home' : 'away' },
    spread: e.spread && o?.spread ? (e.spread.final >= 0.5 ? { market: 'spread', side: 'home', line: o.spread.line } : { market: 'spread', side: 'away', line: 0 - o.spread.line }) : null,
    total: e.total && o?.total ? { market: 'total', side: e.total.final >= 0.5 ? 'over' : 'under', line: o.total.line } : null,
  };
}

export function gradeEntry(e: LedgerEntry, home: number, away: number, at: string): LedgerEntry {
  if (e.result) return e;
  const p = picksOf(e);
  return { ...e, result: { home, away, gradedAt: at, winner: gradePick(p.ml, home, away), spread: p.spread && gradePick(p.spread, home, away), total: p.total && gradePick(p.total, home, away) } };
}

/**
 * Save or refresh a prediction. Once the game's start time has passed the stored one is frozen for good:
 * this function then only marks it frozen and never touches the numbers.
 */
export function recordPrediction(prev: LedgerEntry | undefined, next: LedgerEntry | null, now: number): LedgerEntry | undefined {
  // A postponed game that has not started yet gets a new start time, so its prediction reopens.
  const moved = !!prev && !prev.result && !!next && next.start !== prev.start && now < Date.parse(next.start);
  if (prev && !moved && (prev.frozen || now >= Date.parse(prev.start))) return prev.frozen ? prev : { ...prev, frozen: true };
  if (!next || now >= Date.parse(next.start)) return prev;
  return { ...next, frozen: false, result: null };
}

/** A parlay loses if any leg loses; pushes drop out and the rest are repriced. */
export function gradeParlay(legs: { dec: number; grade: Grade | null }[]): { status: 'open' | 'hit' | 'miss' | 'push'; payout: number } {
  if (legs.some((l) => l.grade === 'miss')) return { status: 'miss', payout: 0 };
  if (legs.some((l) => l.grade == null)) return { status: 'open', payout: legs.reduce((s, l) => s * (l.grade === 'push' ? 1 : l.dec), 1) };
  const won = legs.filter((l) => l.grade === 'hit');
  return won.length ? { status: 'hit', payout: won.reduce((s, l) => s * l.dec, 1) } : { status: 'push', payout: 1 };
}
