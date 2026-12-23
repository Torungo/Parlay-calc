import { useEffect, useId, useMemo, useRef, useState, type KeyboardEvent } from 'react';
import { AnimatePresence, motion } from 'motion/react';
import type { CountryId, Counts } from '@shared/types';
import { BASELINE, byId, COUNTRIES, matchCountries } from '@shared/countries';
import { giveBack } from '@/app/useDialog';
import { spring, useCalm } from '@/lib/motion';
import type { CountrySearchProps } from '@/props';
import { Icon, IconButton } from '@/ui';
import { recentCountries, rememberCountry } from './recent';
import { matchText, recordsText } from './words';
import './search.css';

type Row = { id: CountryId; note: string | null };
type Group = { title: string | null; rows: Row[] };

function groups(query: string, counts: Counts | null, recent: CountryId[]): Group[] {
  if (query.trim()) {
    const rows = matchCountries(query).slice(0, 40).map((m): Row => ({ id: m.country.id, note: matchText(m) }));
    return rows.length ? [{ title: null, rows }] : [];
  }
  // Without counts for these filters, Discogs' overall totals decide the order. The number shown is always the real count.
  const size = (id: CountryId) => counts?.counts[id] ?? (counts ? -1 : BASELINE[id]);
  const most = COUNTRIES.map((c) => c.id).filter((id) => !recent.includes(id) && size(id) > 0).sort((a, b) => size(b) - size(a)).slice(0, 6);
  return [{ title: 'Recent', rows: recent.map((id) => ({ id, note: null })) }, { title: counts && !counts.baselineDate ? 'Most records for these filters' : 'Most records on Discogs', rows: most.map((id) => ({ id, note: null })) }].filter((g) => g.rows.length);
}

export function CountrySearch({ open, counts, onClose, onSelect }: CountrySearchProps) {
  const calm = useCalm();
  return <AnimatePresence>{open && <motion.div key="search" className="map-search" initial={{ opacity: 0 }} animate={{ opacity: 1 }} exit={{ opacity: 0, transition: { duration: 0.1 } }} transition={{ duration: 0.1 }}
    onPointerDown={(e) => { if (e.target === e.currentTarget) onClose(); }}>
    <Panel calm={calm} counts={counts} onClose={onClose} onSelect={onSelect} />
  </motion.div>}</AnimatePresence>;
}

function Panel({ calm, counts, onClose, onSelect }: Omit<CountrySearchProps, 'open'> & { calm: boolean }) {
  const [query, setQuery] = useState(''), [index, setIndex] = useState(0), [recent] = useState(recentCountries), id = useId();
  const panel = useRef<HTMLDivElement>(null), input = useRef<HTMLInputElement>(null), list = useRef<HTMLDivElement>(null);
  const shown = useMemo(() => groups(query, counts, recent), [query, counts, recent]), rows = shown.flatMap((g) => g.rows), at = Math.min(index, rows.length - 1);

  // Focus moves in on open and back to where it was on close, unless I went to a country: then its crate takes it.
  const gone = useRef(false);
  useEffect(() => {
    const before = document.activeElement as HTMLElement | null;
    input.current?.focus();
    return () => { if (!gone.current) giveBack(before, panel.current); };
  }, []);
  useEffect(() => { list.current?.querySelector('[aria-selected="true"]')?.scrollIntoView({ block: 'nearest' }); }, [at, query]);

  const choose = (row: Row | undefined) => { if (row) { gone.current = true; input.current?.blur(); rememberCountry(row.id); onSelect(row.id); onClose(); } };
  const key = (e: KeyboardEvent) => {
    e.stopPropagation(); // the app's own shortcuts stay quiet while this is open
    const step = (n: number) => { e.preventDefault(); if (rows.length) setIndex((at + n + rows.length) % rows.length); };
    if (e.key === 'ArrowDown') step(1);
    else if (e.key === 'ArrowUp') step(-1);
    else if (e.key === 'PageDown') { e.preventDefault(); setIndex(Math.min(rows.length - 1, at + 7)); }
    else if (e.key === 'PageUp') { e.preventDefault(); setIndex(Math.max(0, at - 7)); }
    else if (e.key === 'Enter' && e.target === input.current) { e.preventDefault(); if (!e.nativeEvent.isComposing) choose(rows[at]); }
    else if (e.key === 'Escape' || ((e.ctrlKey || e.metaKey) && e.key.toLowerCase() === 'k')) { e.preventDefault(); onClose(); }
    else if (e.key === 'Tab') {
      const stops = [...panel.current!.querySelectorAll<HTMLElement>('input, button')], i = stops.indexOf(document.activeElement as HTMLElement);
      e.preventDefault(); stops[(i + (e.shiftKey ? -1 : 1) + stops.length) % stops.length].focus();
    }
  };

  let n = -1;
  return (
    <motion.div ref={panel} className="map-search-panel" role="dialog" aria-modal="true" aria-label="Go to a country" onKeyDown={key}
      initial={{ y: calm ? 0 : -14 }} animate={{ y: 0 }} transition={spring.snap}>
      <div className="map-search-field">
        <Icon name="search" size={24} />
        <input ref={input} value={query} onChange={(e) => { setQuery(e.target.value); setIndex(0); }} placeholder="Go to a country" aria-label="Country" autoComplete="off" autoCorrect="off" spellCheck={false} enterKeyHint="go"
          role="combobox" aria-expanded={rows.length > 0} aria-controls={`${id}-list`} aria-autocomplete="list" aria-activedescendant={rows.length ? `${id}-${at}` : undefined} />
        <IconButton name="close" label="Close" onClick={onClose} />
      </div>
      <div ref={list} id={`${id}-list`} role="listbox" aria-label="Countries" className="map-search-list">
        {shown.map((g) => <div key={g.title ?? 'results'} role="group" aria-label={g.title ?? 'Results'}>
          {g.title && <p className="map-search-title" aria-hidden>{g.title}</p>}
          {g.rows.map((r) => {
            const i = ++n, c = byId[r.id];
            return <div key={r.id} id={`${id}-${i}`} role="option" aria-selected={i === at} className="map-search-row" onPointerMove={() => { if (i !== at) setIndex(i); }} onClick={() => choose(r)}>
              <span className="map-search-name">{c.name}</span>
              <span className="map-search-note">{r.note ?? c.region}</span>
              <span className="map-search-count">{recordsText(counts, r.id)}</span>
            </div>;
          })}
        </div>)}
      </div>
      {!rows.length && <p className="map-search-none" role="status">No country matches “{query.trim()}”. Try its English name, an older name like Ceylon, or its capital.</p>}
    </motion.div>
  );
}
