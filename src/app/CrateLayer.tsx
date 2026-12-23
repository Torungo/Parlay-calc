import { useEffect, useMemo, useRef } from 'react';
import { buildItems, VinylCrate } from '@/crate';
import { useApp } from '@/state/app';
import { Button, IconButton } from '@/ui';
import { countryName, CrateMessage, noteFor } from './CrateMessage';
import { countSentence, historySentence } from './sentences';
import { Sheet } from './Sheet';

/** The country crate: header, what there is to say, and the sleeves. Rises over the lower part of the map. */
export function CrateLayer() {
  const { crate, crateLoading, crateError, crateIndex, country, filters, busy, open } = useApp();
  const { redig, widen, toMap, setCrateIndex, openRecord, requestSave } = useApp.getState();
  const items = useMemo(() => (crate ? buildItems(crate) : []), [crate]);
  const name = countryName(country);
  const waiting = (!crate && !crateError) || crateLoading;
  const loading = waiting || (!!crate?.pending && !crate.cards.length);
  const note = waiting ? null : noteFor({ crate, error: crateError });
  const box = useRef<HTMLDivElement>(null);

  // Ready to flip with the keyboard, unless I am busy somewhere else.
  const ready = !loading && items.length > 0;
  useEffect(() => {
    if (ready && !open && (document.activeElement === document.body || document.activeElement === null)) box.current?.querySelector<HTMLElement>('.crate-list')?.focus({ preventScroll: true });
  }, [ready, open]);

  // A sparse crate says its number in the note below, so not twice.
  const sentence = waiting ? (filters.mode === 'artists' ? `Looking for artists from ${name}` : `Looking through records released in ${name}`) : crate && (crate.cards.length > 0 ? !crate.sparse || crate.pending || !!crateError : !note) ? countSentence(crate, name) : null;
  const old = !waiting && crate?.cards.length ? historySentence(crate) : null;
  return (
    <Sheet className="app-crate" label={`${name} crate`}>
      <header className="app-head">
        <div className="app-head-words">
          <h1 className="app-country" data-long={name.length > 18 || undefined}>{name}</h1>
          <p className="app-sentence" aria-live="polite">{sentence && <span>{sentence}</span>}{old && <span>{old}</span>}</p>
        </div>
        <Button icon="dig" onClick={redig} disabled={waiting || !!busy} title="The same search, other records">Dig again</Button>
        <IconButton name="close" label="Back to the map" onClick={toMap} />
      </header>
      {note && <CrateMessage crate={crate} error={crateError} onWiden={widen} onRetry={redig} />}
      {(loading || items.length > 0) && (
        <div className="app-sleeves" ref={box}>
          <VinylCrate
            items={items} index={crateIndex} onIndex={setCrateIndex} loading={loading} label={`Records from ${name}`}
            onPull={(card, _key, rect) => openRecord(card, rect)}
            onSave={(card, _key, from) => requestSave({ card, track: null, video: null, from })}
          />
        </div>
      )}
    </Sheet>
  );
}
