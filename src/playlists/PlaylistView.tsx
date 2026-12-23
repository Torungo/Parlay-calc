import { useCallback, useEffect, useMemo, useRef, useState } from 'react';
import { AnimatePresence } from 'motion/react';
import { api } from '@shared/api';
import type { Entry, EntryQuery, ReleaseCard } from '@shared/types';
import { VinylCrate } from '@/crate';
import type { CrateItem } from '@/props';
import { useApp } from '@/state/app';
import { usePlayer } from '@/state/player';
import { Button, Icon, IconButton } from '@/ui';
import { CrateForm } from './CrateForm';
import { EntryRow, statusItems } from './EntryRow';
import { entryTitle, isFiltering, matches, plural, showTime, STATUS_LABEL } from './logic';
import { MoveSheet } from './MoveSheet';
import { EditText, Menu, SampleFacts, SearchField, Segments, Sheet, StatusMark, type MenuItem } from './parts';
import { playAll, playEntry, useIsCurrent } from './play';
import { SampleFilters } from './SampleFilters';
import { coversOf, usePlaylists } from './store';
import { useDragSort } from './useDragSort';
import './playlists.css';

const NONE: Entry[] = [];
type Look = 'crate' | 'list';
const LOOK = 'world-crate.crate-or-list';
const savedLook = (): Look => { try { return localStorage.getItem(LOOK) === 'list' ? 'list' : 'crate'; } catch { return 'crate'; } };
/** Where I was in each crate, so coming back is not starting over. */
const placeIn = new Map<string, number>();

/** One of my crates, open. The same crate as everywhere else, or a list for dense work. */
export function PlaylistView() {
  const id = useApp((s) => s.playlistId);
  const { list, status, error, load } = usePlaylists();
  const p = list.find((x) => x.id === id);
  useEffect(() => { void load(); }, [load]); // also picks up links I pasted in the player
  const gone = !p && status === 'ready';
  useEffect(() => { if (gone && useApp.getState().view === 'playlist') useApp.getState().toShelf(); }, [gone]);
  if (!p) return <div className="pl-page">{status === 'error' && <div className="pl-state"><h2>Your crates could not be opened</h2><p>{error}</p><Button onClick={() => void load()}>Try again</Button></div>}</div>;
  return <Open key={p.id} id={p.id} />;
}

function Open({ id }: { id: string }) {
  const p = usePlaylists((s) => s.list.find((x) => x.id === id))!, all = usePlaylists((s) => s.entries[id]) ?? NONE;
  const { update, remove, duplicate, reorderEntries, removeEntry } = usePlaylists.getState();
  const samples = p.type === 'samples';
  const [look, setLookState] = useState(savedLook), [q, setQ] = useState<EntryQuery>({}), [renaming, setRenaming] = useState(false), [editing, setEditing] = useState(false), [moving, setMoving] = useState<Entry | null>(null);
  const setLook = (l: Look): void => { setLookState(l); try { localStorage.setItem(LOOK, l); } catch { /* this visit only */ } };
  const filtering = isFiltering(q);
  const shown = useMemo(() => (filtering ? all.filter((e) => matches(e, p.type, q)) : all), [all, q, filtering, p.type]);
  const change = (x: Partial<EntryQuery>): void => setQ((o) => ({ ...o, ...x }));
  const ids = useMemo(() => shown.map((e) => e.id), [shown]);
  const sort = useCallback((next: string[]) => { void reorderEntries(id, next); }, [id, reorderEntries]);

  const open = useCallback((e: Entry, rect: DOMRect | null) => useApp.getState().openRecord(e.release, rect, e), []);
  const menu = useCallback((e: Entry): MenuItem[] => [
    { label: 'Open the record', icon: 'up', run: () => open(e, null) },
    { label: 'Move to another crate', icon: 'crate', run: () => setMoving(e) },
    { label: 'Remove', icon: 'trash', line: true, run: () => void removeEntry(e) },
  ], [open, removeEntry]);
  const crateMenu: MenuItem[] = [
    { label: 'Rename', icon: 'edit', run: () => setRenaming(true) }, { label: 'Color, label and type', icon: 'crate', run: () => setEditing(true) },
    { label: look === 'crate' ? 'Show as a list' : 'Show as a crate', icon: 'filter', run: () => setLook(look === 'crate' ? 'list' : 'crate') },
    { label: 'Duplicate', icon: 'copy', run: () => void duplicate(id).then((d) => { if (d) useApp.getState().toPlaylist(d.id); }) },
    { label: 'Export as CSV', icon: 'download', href: api.csvUrl(id) },
    { label: 'Delete crate', icon: 'trash', line: true, run: () => { useApp.getState().toShelf(); void remove(id); } },
  ];

  return <div className="pl-page pl-open" data-look={look}>
    <header className="pl-head">
      <IconButton name="back" label="Back to your crates" onClick={() => useApp.getState().toShelf()} />
      <div className="pl-headname">
        {renaming ? <EditText className="pl-rename-big" label="Crate name" value={p.name} max={80} onDone={(name) => { setRenaming(false); if (name) void update(id, { name }); }} />
          : <h1 dir="auto" title="Double-click to rename" onDoubleClick={() => setRenaming(true)}>{p.name}</h1>}
        <p>{all.length ? `${plural(all.length, samples ? 'sample' : 'song')}${filtering ? `, ${shown.length} shown` : ''}` : samples ? 'Samples' : 'Songs'}</p>
      </div>
      {all.length > 0 && <SearchField label="Find in this crate" placeholder="Find in this crate" value={q.q ?? ''} onChange={(v) => change({ q: v || undefined })} />}
      {all.length > 0 && <Button kind="main" icon="play" className="pl-playall" title="Play from the first to the last" disabled={!shown.length} onClick={() => playAll(shown)}>Play all</Button>}
      {all.length > 0 && <Segments label="Show as" value={look} onPick={setLook} options={[{ value: 'crate', text: 'Crate' }, { value: 'list', text: 'List' }]} />}
      <Menu label="More for this crate" items={crateMenu} />
    </header>
    {all.length > 0 && (samples || filtering) && <div className="pl-bar">
      {samples && <SampleFilters q={q} onChange={change} entries={all} />}
      {filtering && <Button kind="quiet" onClick={() => setQ({})}>Show all</Button>}
    </div>}
    {!all.length ? <Empty name={p.name} samples={samples} />
      : !shown.length ? <div className="pl-state"><h2>Nothing here matches</h2><p>{plural(all.length, 'record')} in this crate, none with those filters.</p><Button onClick={() => setQ({})}>Show all</Button></div>
        : look === 'crate' ? <Sleeves id={id} shown={shown} samples={samples} color={p.color} label={p.label || p.name} name={p.name} onOpen={open} onSort={sort} menu={menu} />
          : <List shown={shown} ids={ids} samples={samples} onOpen={open} onSort={sort} menu={menu} />}
    <MoveSheet entry={moving} onClose={() => setMoving(null)} />
    <AnimatePresence>{editing && <Sheet size="small" label="Change this crate" onClose={() => setEditing(false)}><h2 className="pl-sheettitle">Change this crate</h2><CrateForm start={p} count={p.count} covers={coversOf(all)} submit="Done" onCancel={() => setEditing(false)} onSubmit={(f) => { setEditing(false); void update(id, f); }} /></Sheet>}</AnimatePresence>
  </div>;
}

const Empty = ({ name, samples }: { name: string; samples: boolean }) => <div className="pl-state">
  <h2>{name} is empty</h2>
  <p>Open a country, find something you like and press <kbd>S</kbd>. {samples ? 'Then mark the breaks, tap the tempo and note the key here.' : 'Then play the whole crate from here.'}</p>
  <Button kind="main" icon="globe" onClick={() => useApp.getState().toMap()}>Go to the map</Button>
</div>;

type Part = { shown: Entry[]; samples: boolean; onOpen: (e: Entry, rect: DOMRect | null) => void; onSort: (ids: string[]) => void; menu: (e: Entry) => MenuItem[] };

function Sleeves({ id, shown, samples, color, label, name, onOpen, onSort, menu }: Part & { id: string; color: string; label: string; name: string }) {
  const divider = `label:${id}`;
  const [index, setIndex] = useState(() => placeIn.get(id) ?? 1);
  const onIndex = useCallback((i: number) => { setIndex(i); placeIn.set(id, i); }, [id]);
  const items = useMemo<CrateItem[]>(() => [{ kind: 'divider', key: divider, label }, ...shown.map((e): CrateItem => ({ kind: 'record', key: e.id, card: e.release, sub: e.track?.title }))], [shown, label, divider]);
  const by = useMemo(() => new Map(shown.map((e) => [e.id, e])), [shown]);
  const box = useRef<HTMLDivElement>(null), opened = useApp((s) => s.open !== null);
  useEffect(() => { if (!opened && (document.activeElement === document.body || !document.activeElement)) box.current?.querySelector<HTMLElement>('.crate-list')?.focus({ preventScroll: true }); }, [opened]);
  return <div className="pl-sleeves" ref={box}>
    <VinylCrate items={items} index={Math.min(index, items.length - 1)} onIndex={onIndex} color={color} label={`Records in ${name}`}
      onPull={(_c: ReleaseCard, key, rect) => { const e = by.get(key); if (e) onOpen(e, rect); }}
      onReorder={(keys) => onSort(keys.filter((k) => k !== divider))}
      caption={(it) => { const e = by.get(it.key); return e ? <Caption entry={e} among={shown} samples={samples} menu={menu} /> : null; }} />
  </div>;
}

function Caption({ entry: e, among, samples, menu }: { entry: Entry; among: Entry[]; samples: boolean; menu: (e: Entry) => MenuItem[] }) {
  const current = useIsCurrent(e), playing = usePlayer((s) => current && (s.state === 'playing' || s.state === 'loading')), r = e.release;
  return <div className="pl-cap">
    <div className="crate-names">
      <h3 dir="auto" title={entryTitle(e)}>{entryTitle(e)}</h3>
      <p className="crate-artist" dir="auto" title={r.artist}>{r.artist}</p>
      {e.track && <p className="crate-fact" dir="auto" title={r.title}>From {r.title}</p>}
      <p className="crate-origin">{r.year ?? 'Year unknown'}<span>{r.country ? `Released in ${r.country}` : 'Release country unknown'}</span></p>
    </div>
    {samples && <SampleFacts entry={e} />}
    {samples && e.markers.length > 0 && <ul className="pl-capmarks" aria-label="Markers">{e.markers.slice(0, 4).map((m) => <li key={m.id}><button type="button" className="pl-chip" aria-label={`Play from ${showTime(m.seconds)}${m.note ? `, ${m.note}` : ''}`} onClick={() => void playEntry(e, { at: m.seconds })}><b>{showTime(m.seconds)}</b>{m.note && <span>{m.note}</span>}</button></li>)}{e.markers.length > 4 && <li className="pl-aside">{e.markers.length - 4} more</li>}</ul>}
    {e.note && <p className="pl-capnote" dir="auto">{e.note}</p>}
    <div className="pl-capact">
      <Button kind="main" onClick={() => void playEntry(e, { among })}><Icon name={playing ? 'pause' : 'play'} /><span>{playing ? 'Pause' : 'Play'}</span></Button>
      {samples && <Menu label={`Status: ${STATUS_LABEL[e.status]}. Change it`} items={statusItems(e)} className="pl-capstatus"><StatusMark status={e.status} />{STATUS_LABEL[e.status]}</Menu>}
      <Menu label="More for this record" items={menu(e)} />
    </div>
  </div>;
}

function List({ shown, ids, samples, onOpen, onSort, menu }: Part & { ids: string[] }) {
  const drag = useDragSort({ ids, onSort, axis: 'y' });
  return <div className="pl-scroll"><ul className="pl-list" aria-label="Records in this crate">
    {shown.map((e) => <li key={e.id} ref={drag.ref(e.id)}><EntryRow entry={e} samples={samples} among={shown} onOpen={onOpen} menu={menu} onDrag={drag.start} onNudge={drag.nudge} /></li>)}
  </ul></div>;
}
