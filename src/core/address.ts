/**
 * The address bar says where I am ("#ghana/funk-soul/1970s"), so the browser's Back button goes one step out, a reload comes back to the
 * same place, and a record has a link of its own ("#ghana/r123456").
 */
import { byId, COUNTRIES } from '@shared/countries';
import { DECADES, GENRES, type CountryId, type Filters } from '@shared/types';
import { go, useStore, type State } from './store';

export type Place = { view: 'planet' | 'crate' | 'mine'; country: CountryId | null; record: number | null; filters: Filters };
const slug = (s: string): string => s.normalize('NFKD').replace(/\p{M}/gu, '').toLowerCase().replace(/'/g, '').replace(/[^a-z0-9]+/g, '-').replace(/^-|-$/g, '');
const genres = GENRES.map((g) => slug(g.name)), decades = DECADES.map((d) => (d === 0 ? 'before-1950' : d === 2000 ? '2000-on' : `${d}s`)), names = new Map(COUNTRIES.map((c) => [slug(c.name), c.id]));
const MINE = 'your-crates';

export function write(s: Pick<State, 'view' | 'country' | 'filters' | 'deck' | 'front'>): string {
  if (s.view === 'mine' || (s.view === 'record' && !s.country)) return `#${MINE}`;
  const { genre, decade } = s.filters, parts = [s.country ? slug(byId[s.country].name) : '', genre === null ? '' : genres[genre], decade === null ? '' : decades[DECADES.indexOf(decade as never)], s.view === 'record' && s.deck[s.front] ? `r${s.deck[s.front].id}` : ''].filter(Boolean);
  return parts.length ? `#${parts.join('/')}` : '';
}
/** Reads an address. What it does not know it leaves out. */
export function read(hash: string): Place {
  const p: Place = { view: 'planet', country: null, record: null, filters: { genre: null, decade: null } };
  for (const part of decodeURIComponent(hash.replace(/^#/, '')).split('/')) {
    if (part === MINE) p.view = 'mine';
    else if (names.has(part)) { p.view = 'crate'; p.country = names.get(part)!; }
    else if (genres.includes(part)) p.filters.genre = genres.indexOf(part);
    else if (decades.includes(part)) p.filters.decade = DECADES[decades.indexOf(part)];
    else if (/^r\d{1,10}$/.test(part)) p.record = Number(part.slice(1));
  }
  return p;
}
const depth = (s: Pick<State, 'view'>): number => ({ planet: 0, crate: 1, mine: 1, record: 2 })[s.view];

function open(p: Place): void {
  useStore.setState({ filters: p.filters });
  if (p.view === 'mine') go.openMine(); else if (p.country) go.visit(p.country, p.record); else go.home();
}
/** Keeps the address and the page in step. Call once, when everything has been loaded. */
export function follow(): () => void {
  let quiet = true, last = useStore.getState();
  const here = () => location.pathname + location.search;
  const first = read(location.hash); if (location.hash && (first.view !== 'planet' || first.filters.genre !== null || first.filters.decade !== null)) open(first);
  quiet = false; last = useStore.getState(); history.replaceState(null, '', here() + write(last));
  const off = useStore.subscribe((s) => {
    if (quiet || (s.view === last.view && s.country === last.country && s.filters === last.filters && (s.view !== 'record' || (s.front === last.front && s.deck === last.deck)))) return;
    const to = write(s), deeper = depth(s) > depth(last) || (s.country !== last.country && s.country !== null && last.country !== null); last = s;
    if (to === location.hash) return;
    if (deeper) history.pushState(null, '', here() + to); else history.replaceState(null, '', here() + to);
  });
  const back = () => {
    const now = useStore.getState(), p = read(location.hash);
    if (location.hash === write(now)) { history.back(); return; } // a step I already took back myself
    quiet = true;
    // One step out of a record leaves the crate as it is.
    if (now.view === 'record' && p.view !== 'planet' && !p.record && p.country === now.country) go.putBack(); else open(p);
    quiet = false; last = useStore.getState();
  };
  window.addEventListener('popstate', back);
  return () => { off(); window.removeEventListener('popstate', back); };
}
