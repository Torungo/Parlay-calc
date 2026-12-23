import { useRef, type KeyboardEvent } from 'react';

type Option<T> = { value: T; text: string };
type Props<T> = { label: string; options: Option<T>[]; value: T; columns: number; onPick: (v: T) => void };

/** A grid of choices with one tab stop. Arrows move, Enter or Space picks, a letter jumps to the next match. */
export function Options<T extends string | number | null>({ label, options, value, columns, onPick }: Props<T>) {
  const box = useRef<HTMLDivElement>(null);
  const chosen = Math.max(0, options.findIndex((o) => o.value === value));
  const move = (e: KeyboardEvent) => {
    const all = [...(box.current?.children ?? [])] as HTMLElement[];
    const at = all.indexOf(document.activeElement as HTMLElement);
    if (at < 0 || e.ctrlKey || e.metaKey || e.altKey) return;
    let to = -1;
    if (e.key === 'ArrowRight') to = at + 1;
    else if (e.key === 'ArrowLeft') to = at - 1;
    else if (e.key === 'ArrowDown') to = at + columns;
    else if (e.key === 'ArrowUp') to = at - columns;
    else if (e.key === 'Home') to = 0;
    else if (e.key === 'End') to = all.length - 1;
    else if (/^[\p{L}\p{N}]$/u.test(e.key)) {
      const k = e.key.toLowerCase();
      for (let i = 1; i <= all.length; i++) { const j = (at + i) % all.length; if (options[j].text.toLowerCase().startsWith(k)) { to = j; break; } }
    } else return;
    e.preventDefault(); e.stopPropagation();
    if (!all[to]) return;
    all[at].tabIndex = -1; all[to].tabIndex = 0;
    all[to].focus();
  };
  return (
    <div className="flt-options" role="listbox" aria-label={label} ref={box} style={{ gridTemplateColumns: `repeat(${columns}, minmax(0, 1fr))` }} onKeyDown={move}>
      {options.map((o, i) => (
        <button key={String(o.value)} type="button" role="option" aria-selected={o.value === value} tabIndex={i === chosen ? 0 : -1} className="flt-option" data-any={o.value === null} onClick={() => onPick(o.value)}>{o.text}</button>
      ))}
    </div>
  );
}
