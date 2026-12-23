import { useEffect, useMemo, useRef, type CSSProperties } from 'react';
import { buildItems, VinylCrate } from '@/crate';
import { count } from '@/lib/format';
import type { CrateItem } from '@/props';
import { useApp } from '@/state/app';
import { Button, IconButton } from '@/ui';
import { countryName, CrateMessage, noteFor } from './CrateMessage';
import { countSentence, historySentence } from './sentences';
import { Sheet } from './Sheet';
import { WaitLine } from './WaitLine';

/** The longest word decides how large a country can be set, so "Turkmenistan" fits the same column as "Mali". */
const longest = (name: string): number => Math.max(...name.split(/[\s-]+/).map((w) => w.length));

/** The country crate: its name and sections, the sleeves, and what there is to say. Rises over the lower part of the map. */
export function CrateLayer() {
  const { crate, crateLoading, crateError, crateIndex, country, filters, busy, open } = useApp();
  const { redig, widen, toMap, setCrateIndex, openRecord, requestSave } = useApp.getState();
  const items = useMemo(() => (crate ? buildItems(crate) : []), [crate]);
  const name = countryName(country);
  const waiting = (!crate && !crateError) || crateLoading;
  const loading = waiting || (!!crate?.pending && !crate.cards.length);
  const note = waiting ? null : noteFor({ crate, error: crateError });
  const whole = !!crate && crate.repeats !== null && !crate.pending && !crateError && crate.cards.length + crate.repeats >= (crate.total ?? Infinity); // all there is, so another dig would bring the same
  const bare = !loading && items.length === 0; // the crate stays, and the words stand beside it
  const box = useRef<HTMLDivElement>(null);

  // Ready to flip with the keyboard, unless I am busy somewhere else.
  const ready = !loading && items.length > 0;
  useEffect(() => {
    if (ready && !open && (document.activeElement === document.body || document.activeElement === null)) box.current?.querySelector<HTMLElement>('.crate-list')?.focus({ preventScroll: true });
  }, [ready, open]);

  // A sparse crate says its number in the note, so not twice.
  const sentence = waiting ? (filters.mode === 'artists' ? `Looking for artists from ${name}` : `Looking through records released in ${name}`) : crate && (crate.cards.length > 0 ? !crate.sparse || crate.pending || !!crateError : !note) ? countSentence(crate, name) : null;
  const old = !waiting && crate?.cards.length ? historySentence(crate) : null;
  const message = note && <CrateMessage crate={crate} error={crateError} onWiden={widen} onRetry={redig} />;
  return (
    <Sheet className="app-crate" label={`${name} crate`}>
      <div className="app-aside">
        <header className="app-head">
          <h1 className="app-country" key={name} style={{ '--long': longest(name) } as CSSProperties}>{name}</h1>
          <p className="app-sentence" aria-live="polite">{sentence && <span>{sentence}</span>}{old && <span>{old}</span>}</p>
          <WaitLine active={waiting} className="app-wait" />
        </header>
        {!bare && message}
        {!bare && (waiting || (!whole && !crate?.pending)) && <Button icon="again" className="app-again" onClick={redig} disabled={waiting || !!busy} title="The same search, other records">Dig again</Button>}
        {ready && <Sections key={crate?.digId} items={items} index={crateIndex} onGo={setCrateIndex} />}
      </div>
      <div className="app-sleeves" ref={box}>
        <VinylCrate
          items={items} index={crateIndex} onIndex={setCrateIndex} loading={loading} label={`Records from ${name}`} aside={bare ? message : undefined}
          onPull={(card, _key, rect) => openRecord(card, rect)}
          onSave={(card, _key, from) => requestSave({ card, track: null, video: null, from })}
        />
      </div>
      <IconButton name="close" label="Back to the map" className="app-shut" onClick={toMap} />
    </Sheet>
  );
}

/** The divider cards of this crate as a list. The card of the section I am in slides along as I flip. */
function Sections({ items, index, onGo }: { items: CrateItem[]; index: number; onGo: (i: number) => void }) {
  const list = useMemo(() => {
    const out: { at: number; label: string; n: number }[] = [];
    items.forEach((it, i) => { if (it.kind === 'divider') out.push({ at: i, label: it.label, n: 0 }); else if (out.length) out[out.length - 1].n++; });
    return out;
  }, [items]);
  const here = Math.max(0, list.findLastIndex((s) => s.at <= index)), ul = useRef<HTMLUListElement>(null);
  const last = useRef(here);
  useEffect(() => {
    if (last.current === here) return; // looking costs a layout, and a new list is at its start anyway
    last.current = here;
    const el = ul.current, li = el?.children[here] as HTMLElement | undefined; // scrolls this list only, never the page
    if (!el || !li) return;
    if (li.offsetTop < el.scrollTop) el.scrollTop = li.offsetTop; else if (li.offsetTop + li.offsetHeight > el.scrollTop + el.clientHeight) el.scrollTop = li.offsetTop + li.offsetHeight - el.clientHeight;
  }, [here]);
  if (list.length < 2) return null;
  return (
    <nav className="app-sections" aria-label="Sections in this crate">
      <ul ref={ul} style={{ '--here': here } as CSSProperties}>
        {list.map((s, i) => <li key={s.at}><button type="button" aria-current={i === here || undefined} onClick={() => onGo(s.at + 1)}><span dir="auto">{s.label}</span><i>{count(s.n)}<span className="sr"> records</span></i></button></li>)}
      </ul>
    </nav>
  );
}
