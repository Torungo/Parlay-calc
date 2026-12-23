import { useId, useMemo, useRef, useState, type KeyboardEvent } from 'react';
import styles from '@shared/styles.json';
import { groupStyles } from './genre-styles';

type Props = { genre: string | null; value: string | null; onPick: (s: string | null) => void; autoFocus?: boolean };

/** Search box over every Discogs style. Those that go with the genre come first. */
export function StylePicker({ genre, value, onPick, autoFocus }: Props) {
  const [query, setQuery] = useState('');
  const id = useId();
  const list = useRef<HTMLDivElement>(null);
  const groups = useMemo(() => groupStyles(styles, genre, query), [genre, query]);
  const flat = useMemo<(string | null)[]>(() => [...(query ? [] : [null]), ...groups.flatMap((g) => g.styles)], [groups, query]);
  const [at, setAt] = useState(() => Math.max(0, flat.indexOf(value)));
  const optionId = (i: number) => `${id}-${i}`;

  const go = (i: number) => { const to = Math.min(flat.length - 1, Math.max(0, i)); setAt(to); list.current?.querySelector(`[id="${optionId(to)}"]`)?.scrollIntoView({ block: 'nearest' }); };
  const key = (e: KeyboardEvent) => {
    if (e.key === 'ArrowDown') go(at + 1);
    else if (e.key === 'ArrowUp') go(at - 1);
    else if (e.key === 'PageDown') go(at + 8);
    else if (e.key === 'PageUp') go(at - 8);
    else if (e.key === 'Enter') { if (at < flat.length) onPick(flat[at]); }
    else return;
    e.preventDefault();
  };
  const option = (s: string | null, i: number) => (
    <button key={s ?? ''} id={optionId(i)} type="button" role="option" tabIndex={-1} aria-selected={s === value} className="flt-option" data-any={s === null} data-at={i === at} onClick={() => onPick(s)} onPointerMove={() => { if (i !== at) setAt(i); }}>{s ?? 'Any style'}</button>
  );
  let n = query ? 0 : 1;
  return (
    <div className="flt-style">
      <input
        className="field" data-first={autoFocus || undefined} placeholder="Search all styles" value={query} autoComplete="off" spellCheck={false}
        role="combobox" aria-label="Search styles" aria-expanded aria-controls={`${id}-list`} aria-activedescendant={flat.length ? optionId(at) : undefined} aria-autocomplete="list"
        onChange={(e) => { setQuery(e.target.value); setAt(0); list.current?.scrollTo(0, 0); }} onKeyDown={key}
      />
      <div className="flt-list" role="listbox" id={`${id}-list`} aria-label="Styles" ref={list}>
        {!query && option(null, 0)}
        {groups.map((g) => (
          <div role="group" aria-label={g.title} key={g.title}>
            {(genre || query === '') && <p className="flt-group" aria-hidden>{g.title}</p>}
            {g.styles.map((s) => option(s, n++))}
          </div>
        ))}
        {!flat.length && <p className="flt-none">Discogs has no style called “{query}”.</p>}
      </div>
    </div>
  );
}
