import { DEFAULT_FILTERS, type Crate, type Filters, type WidenOption } from '@shared/types';
import { count } from '@/lib/format';
import type { Failure } from '@/state/app';

const records = (n: number) => `${count(n)} ${n === 1 ? 'record' : 'records'}`;

/** The line under the country name. Only says what is known; "about" when Discogs counted near-miss names too. */
export function countSentence(crate: Crate, country: string): string {
  const here = crate.cards.length;
  if (crate.filters.mode === 'artists') {
    const who = `${records(here)} by artists from ${country}`;
    if (!crate.artists || crate.pending) return who;
    return `${who}, after checking ${count(crate.artists.checked)} of ${count(crate.artists.known)}`;
  }
  if (crate.total === null) return `${records(here)} in this crate`;
  if (crate.total === 0) return 'No records released here match';
  const all = `${crate.totalExact ? '' : 'About '}${records(crate.total)} released here ${crate.total === 1 ? 'matches' : 'match'}`, twice = crate.repeats ?? 0;
  if (crate.repeats !== null && here + twice >= crate.total) { // every match was seen
    if (!twice) return here === 1 ? '1 record released here matches, and this is it' : here === 2 ? `${all}, both in this crate` : `${all}, all in this crate`;
    return `${all}. ${count(twice)} ${twice === 1 ? 'repeats' : 'repeat'} a song, so ${count(here)} ${here === 1 ? 'is' : 'are'} in this crate`;
  }
  return `${all}. ${count(here)} ${here === 1 ? 'is' : 'are'} in this crate, no song twice`;
}

/** Older country names that brought something in: "Including Zaire 1,204 and Belgian Congo 80". */
export function historySentence(crate: Crate): string | null {
  const old = crate.searched.filter((s) => s.historical && s.total > 0).map((s) => `${s.name} ${count(s.total)}`);
  if (!old.length || crate.filters.mode === 'artists') return null;
  return `Including ${old.length === 1 ? old[0] : `${old.slice(0, -1).join(', ')} and ${old.at(-1)}`}`;
}

export type Note = { title: string; body?: string; widen?: boolean; retry?: boolean; progress?: { checked: number; known: number } };

const FAILS: Record<Failure['code'], Note> = {
  no_token: { title: 'Discogs needs your token first' },
  bad_token: { title: 'Discogs did not accept the token' },
  offline: { title: 'No connection to Discogs', body: 'Check your internet connection, then try again. Your own crates still work.', retry: true },
  rate_limited: { title: 'Discogs asked for a short break', body: 'It allows 60 requests a minute. Wait a little, then try again.', retry: true },
  storage: { title: 'This browser does not let the site save anything', body: 'Private windows and blocked site data do that. Open the site in a normal window.', retry: true },
  upstream: { title: 'Discogs did not answer properly', body: 'The problem is on their side. It usually passes within a few minutes.', retry: true },
  not_found: { title: 'Discogs could not find that', body: 'It may have been removed. Dig again for something else.', retry: true },
  bad_request: { title: 'That search did not work', body: 'Change a filter, or try again.', retry: true },
};
export const failNote = (e: Failure): Note => FAILS[e.code] ?? FAILS.upstream;

/** Artists mode while it fills: "Checked 6 of 20 artists from Ethiopia so far". */
const progress = (crate: Crate, country: string): Note => ({
  title: crate.artists ? `Checked ${count(crate.artists.checked)} of ${count(crate.artists.known)} artists from ${country} so far` : `Looking for artists from ${country}`,
  ...(crate.artists ? { progress: crate.artists } : {}),
});

/** What to say about a crate, or null when there is nothing worth saying. `noName`: Discogs has no entry for this country at all. */
export function crateNote(crate: Crate, country: string, noName: boolean): Note | null {
  const n = crate.cards.length;
  if (crate.pending) return progress(crate, country);
  if (n === 0) {
    if (crate.filters.mode === 'artists') {
      const looked = crate.artists ? `Checked ${count(crate.artists.checked)} ${crate.artists.checked === 1 ? 'artist' : 'artists'} from ${country}.` : `MusicBrainz lists no artists from ${country}.`;
      return { title: 'No records found', body: [looked, crate.notice].filter(Boolean).join(' '), widen: true };
    }
    if (noName) {
      const old = crate.searched.map((s) => s.name);
      return { title: `Discogs has no releases from ${country}`, body: old.length ? `It has no entry for the country, and nothing under ${old.join(' or ')} either. Artists from there may have records that came out elsewhere.` : 'It has no entry for the country. Artists from there may have records that came out elsewhere.', widen: true };
    }
    if (crate.total) return { title: 'None of them could be loaded', body: crate.notice ?? `Discogs counts ${records(crate.total)} for this search, but none came back this time.`, retry: true, widen: true };
    return { title: 'Nothing in this crate', body: ['Discogs has no records for this search.', crate.notice].filter(Boolean).join(' '), widen: true };
  }
  if (crate.sparse) {
    const known = crate.filters.mode === 'released' && crate.total !== null;
    const twice = crate.repeats ?? 0, all = known && n + twice >= crate.total!;
    const rest = twice ? ` ${count(twice)} ${twice === 1 ? 'repeats' : 'repeat'} a song, so ${count(n)} ${n === 1 ? 'is' : 'are'} here.` : all || !crate.totalExact ? ' That is everything there is.' : '';
    const title = !known ? `Only ${records(n)} found.` : `Discogs has only ${records(crate.totalExact ? crate.total! : n + twice)} for this search.${rest}`;
    return { title, body: crate.notice ?? undefined, widen: true };
  }
  return crate.notice ? { title: crate.notice } : null;
}

/** One-click ways out, in case the crate came without any. Totals stay unknown because nobody counted. */
export function fallbackWiden(f: Filters): WidenOption[] {
  const o: WidenOption[] = [];
  if (f.decade !== null) o.push({ id: 'decade', label: 'Any decade', patch: { decade: null }, total: null });
  if (f.genre !== null) o.push({ id: 'genre', label: 'Any genre', patch: { genre: null }, total: null });
  if (f.rarity !== DEFAULT_FILTERS.rarity) o.push({ id: 'rarity', label: 'Any rarity', patch: { rarity: DEFAULT_FILTERS.rarity }, total: null });
  if (f.mode === 'released') o.push({ id: 'artists', label: 'Artists from here', patch: { mode: 'artists' }, total: null });
  else o.push({ id: 'released', label: 'Released here', patch: { mode: 'released' }, total: null });
  return o;
}
