import { useCallback, useEffect, useMemo, useRef, useState, type PointerEvent } from 'react';
import { AnimatePresence } from 'motion/react';
import { api } from '@/engine/api';
import type { Copy } from '@/engine/crates/backup';
import type { Backup, Entry, EntryQuery, Playlist, PlaylistType } from '@shared/types';
import { closeShelf } from '@/app/levels';
import { setShell } from '@/app/shell';
import { GhostCrate, MiniCrate } from '@/crate';
import { useApp } from '@/state/app';
import { toast } from '@/state/toasts';
import { Button, Icon, IconButton } from '@/ui';
import { CrateForm, freshCrate } from './CrateForm';
import { EntryRow } from './EntryRow';
import { isFiltering, plural } from './logic';
import { MoveSheet } from './MoveSheet';
import { EditText, Menu, SearchField, Segments, Sheet, type MenuItem } from './parts';
import { SampleFilters } from './SampleFilters';
import { coversOf, usePlaylists } from './store';
import { useDragSort } from './useDragSort';
import './playlists.css';

const KINDS: { type: PlaylistType; title: string; say: string }[] = [
  { type: 'samples', title: 'Samples', say: 'To chop' },
  { type: 'songs', title: 'Songs', say: 'To listen to' },
];

/** All my crates, standing on two shelves: samples and songs. */
export function Shelf() {
  const { list, entries, status, error, load } = usePlaylists();
  const { create, update } = usePlaylists.getState();
  const [q, setQ] = useState<EntryQuery>({}), [filters, setFilters] = useState(false);
  const [making, setMaking] = useState<PlaylistType | null>(null), [editing, setEditing] = useState<string | null>(null), [file, setFile] = useState<{ name: string; data: Backup } | null>(null), [copies, setCopies] = useState<Copy[] | null>(null);
  const picker = useRef<HTMLInputElement>(null);
  useEffect(() => { void load(); }, [load]);
  const change = (x: Partial<EntryQuery>): void => setQ((o) => ({ ...o, ...x }));
  const filtering = isFiltering(q), all = useMemo(() => Object.values(entries).flat(), [entries]), edited = list.find((p) => p.id === editing);

  const readFile = async (f: File | undefined): Promise<void> => {
    if (!f) return;
    try {
      const data = JSON.parse(await f.text()) as Backup;
      if (data?.app !== 'world-crate' || !Array.isArray(data.playlists) || !Array.isArray(data.entries)) throw new Error();
      setFile({ name: f.name, data });
    } catch { toast('That is not a World Crate backup file.'); }
  };
  // With copies in this browser I choose between those and a file. Without any it can only be a file.
  const restore = (): void => { void api.keptCopies().catch(() => []).then((l) => { if (l.length) setCopies(l); else picker.current?.click(); }); };
  const useCopy = async (c: Copy): Promise<void> => { try { const data = await api.keptCopy(c.name); setCopies(null); setFile({ name: 'The copy in this browser', data }); } catch (e) { toast((e as Error).message); } };
  const tools: MenuItem[] = [
    { label: 'Export everything as CSV', icon: 'download', run: () => void api.saveCsv(), disabled: !all.length }, { label: 'Save a backup', icon: 'save', run: () => void api.saveBackup() },
    { label: 'Restore from a backup', icon: 'upload', line: true, run: restore },
    { label: 'Discogs token', icon: 'link', line: true, run: () => setShell({ setup: true }) },
  ];

  return <div className="pl-page pl-shelf">
    <header className="pl-head">
      <div className="pl-headname"><h1 className="pl-plain">Your crates</h1></div>
      {list.length > 0 && <SearchField label="Search every crate" placeholder="Search every crate" value={q.q ?? ''} onChange={(v) => change({ q: v || undefined })} />}
      {list.length > 0 && <Button icon="filter" aria-expanded={filters} className="pl-filterbutton" onClick={() => { setFilters(!filters); if (filters) setQ({ q: q.q }); }}><span>Filter</span></Button>}
      {list.length > 0 && <Button kind="main" icon="plus" className="pl-new" onClick={() => setMaking('samples')}><span>New crate</span></Button>}
      <Menu label="Export, back up and restore" items={tools} />
      <IconButton name="close" label="Close your crates" onClick={closeShelf} />
      <input ref={picker} type="file" accept=".json,application/json" hidden onChange={(e) => { void readFile(e.target.files?.[0]); e.target.value = ''; }} />
    </header>
    {filters && list.length > 0 && <div className="pl-bar">
      <Segments label="Type" value={q.type ?? 'all'} onPick={(v) => (v === 'songs' ? setQ({ q: q.q, type: 'songs' }) : change({ type: v === 'all' ? undefined : v }))} options={[{ value: 'all', text: 'Everything' }, { value: 'samples', text: 'Samples' }, { value: 'songs', text: 'Songs' }]} />
      {q.type !== 'songs' && <SampleFilters q={q} onChange={change} entries={all.filter((e) => list.find((p) => p.id === e.playlistId)?.type === 'samples')} />}
    </div>}

    {status === 'error' ? <div className="pl-state"><h2>Your crates could not be opened</h2><p>{error}</p><Button onClick={() => void load()}>Try again</Button></div>
      : status !== 'ready' ? <div className="pl-state" aria-busy="true"><p>Fetching your crates</p></div>
        : filtering ? <Results q={q} list={list} onClear={() => setQ({})} />
          : !list.length ? <First onMake={setMaking} onRestore={restore} />
            : <div className="pl-scroll">{KINDS.map((k) => <Board key={k.type} {...k} list={list} entries={entries} onNew={() => setMaking(k.type)} onEdit={setEditing} />)}
              <p className="pl-kept">Your crates are kept in this browser only. <button type="button" className="pl-textbutton" onClick={() => void api.saveBackup()}>Save a backup</button> now and then, or to take them to another device.</p>
            </div>}

    <AnimatePresence>
      {making && <Sheet key="new" size="small" label="New crate" onClose={() => setMaking(null)}><h2 className="pl-sheettitle">New crate</h2>
        <CrateForm start={freshCrate(list, '', making)} submit="Make crate" onCancel={() => setMaking(null)} onSubmit={async (f) => { if (await create(f)) setMaking(null); }} /></Sheet>}
      {edited && <Sheet key="edit" size="small" label="Change this crate" onClose={() => setEditing(null)}><h2 className="pl-sheettitle">Change this crate</h2>
        <CrateForm start={edited} count={edited.count} covers={coversOf(entries[edited.id])} submit="Done" onCancel={() => setEditing(null)} onSubmit={(f) => { setEditing(null); void update(edited.id, f); }} /></Sheet>}
      {copies && <Sheet key="copies" size="small" label="Restore from a backup" onClose={() => setCopies(null)}><Copies list={copies} onPick={(c) => void useCopy(c)} onFile={() => { setCopies(null); picker.current?.click(); }} /></Sheet>}
      {file && <Sheet key="restore" size="small" label="Restore from a backup" onClose={() => setFile(null)}><Restore file={file} now={{ crates: list.length, records: all.length }} onClose={() => setFile(null)} /></Sheet>}
    </AnimatePresence>
  </div>;
}

/** Nothing saved yet: say what crates are for and make the first one. */
const First = ({ onMake, onRestore }: { onMake: (t: PlaylistType) => void; onRestore: () => void }) => <div className="pl-first">
  <div className="pl-firstcrate" aria-hidden><MiniCrate playlist={{ name: 'Your first crate', color: '#c2602f', label: '', count: 0, type: 'samples' }} covers={[]} size="lg" /></div>
  <div>
    <h2>Start your first crate</h2>
    <p>Keep what you dig up. A Samples crate holds markers, tempo, key and tags for each record. A Songs crate just plays.</p>
    <div className="pl-firstact"><Button kind="main" icon="plus" onClick={() => onMake('samples')}>Samples crate</Button><Button icon="plus" onClick={() => onMake('songs')}>Songs crate</Button></div>
    <button type="button" className="pl-textbutton" onClick={onRestore}>Restore from a backup</button>
  </div>
</div>;

function Board({ type, title, say, list, entries, onNew, onEdit }: { type: PlaylistType; title: string; say: string; list: Playlist[]; entries: Record<string, Entry[]>; onNew: () => void; onEdit: (id: string) => void }) {
  const mine = useMemo(() => list.filter((p) => p.type === type), [list, type]), ids = useMemo(() => mine.map((p) => p.id), [mine]);
  const sort = useCallback((next: string[]) => { void usePlaylists.getState().reorder(next); }, []);
  const drag = useDragSort({ ids, onSort: sort });
  const [said, setSaid] = useState('');
  const nudge = (p: Playlist, dir: 1 | -1): void => { if (drag.nudge(p.id, dir)) setSaid(`${p.name} is now ${ids.indexOf(p.id) + 1 + dir} of ${ids.length}`); };
  const records = mine.reduce((n, p) => n + p.count, 0);
  return <section className="pl-board" aria-label={title}>
    <header><h2>{title}</h2><p>{mine.length ? `${plural(mine.length, 'crate')}, ${plural(records, 'record')}` : say}</p></header>
    <ul className="pl-crates">
      {mine.map((p, i) => <Standing key={p.id} p={p} covers={coversOf(entries[p.id])} first={i === 0} last={i === mine.length - 1} dragRef={drag.ref(p.id)} onDrag={(e) => drag.start(p.id, e)} onNudge={(d) => nudge(p, d)} onEdit={() => onEdit(p.id)} />)}
      <li><button type="button" className="pl-gap" onClick={onNew}><GhostCrate /><span><Icon name="plus" />New {title.toLowerCase()} crate</span></button></li>
    </ul>
    <div className="sr" role="status">{said}</div>
  </section>;
}

function Standing({ p, covers, first, last, dragRef, onDrag, onNudge, onEdit }: { p: Playlist; covers: (string | null)[]; first: boolean; last: boolean; dragRef: (el: HTMLElement | null) => void; onDrag: (e: PointerEvent<HTMLElement>) => void; onNudge: (d: 1 | -1) => void; onEdit: () => void }) {
  const [renaming, setRenaming] = useState(false), button = useRef<HTMLButtonElement>(null);
  const { update, remove, duplicate } = usePlaylists.getState();
  const items: MenuItem[] = [
    { label: 'Rename', icon: 'edit', run: () => setRenaming(true) }, { label: 'Color, label and type', icon: 'crate', run: onEdit }, { label: 'Duplicate', icon: 'copy', run: () => void duplicate(p.id) },
    { label: 'Export as CSV', icon: 'download', run: () => void api.saveCsv(p.id) },
    { label: 'Move earlier', icon: 'back', line: true, disabled: first, run: () => onNudge(-1) }, { label: 'Move later', icon: 'next', disabled: last, run: () => onNudge(1) },
    { label: 'Delete', icon: 'trash', line: true, run: () => void remove(p.id) },
  ];
  return <li ref={dragRef} className="pl-standing">
    <button ref={button} type="button" className="pl-crate" aria-label={`${p.name}, ${plural(p.count, p.type === 'samples' ? 'sample' : 'song')}. Open it`} aria-keyshortcuts="Alt+ArrowLeft Alt+ArrowRight F2" draggable={false}
      onPointerDown={(e) => { if (e.pointerType === 'mouse' && !renaming) onDrag(e); }} onClick={() => { if (!renaming) useApp.getState().toPlaylist(p.id); }}
      onKeyDown={(e) => { if (e.altKey && (e.key === 'ArrowLeft' || e.key === 'ArrowRight')) { e.preventDefault(); e.stopPropagation(); onNudge(e.key === 'ArrowLeft' ? -1 : 1); } else if (e.key === 'F2') { e.preventDefault(); setRenaming(true); } }}>
      <MiniCrate playlist={p} covers={covers} size="lg" />
    </button>
    {renaming && <EditText className="pl-rename" label="Crate name" value={p.name} max={80} onDone={(name) => { setRenaming(false); if (name) void update(p.id, { name }); button.current?.focus({ preventScroll: true }); }} />}
    <span className="pl-standact"><button type="button" className="iconbtn pl-handle pl-touchhandle" aria-label={`Drag ${p.name} to another place`} onPointerDown={onDrag}><Icon name="drag" /></button><Menu label={`More for ${p.name}`} items={items} /></span>
  </li>;
}

function Results({ q, list, onClear }: { q: EntryQuery; list: Playlist[]; onClear: () => void }) {
  const [found, setFound] = useState<Entry[] | null>(null), [error, setError] = useState<string | null>(null), [moving, setMoving] = useState<Entry | null>(null);
  const rev = usePlaylists((s) => s.rev), by = useMemo(() => new Map(list.map((p) => [p.id, p])), [list]);
  const live = usePlaylists((s) => s.entries);
  useEffect(() => {
    let gone = false;
    const t = setTimeout(() => { api.searchEntries(q).then((l) => { if (!gone) { setFound(l); setError(null); } }, (e: Error) => { if (!gone) setError(e.message); }); }, 140);
    return () => { gone = true; clearTimeout(t); };
  }, [q, rev]);
  // What was found, in its newest version.
  const rows = useMemo(() => found?.flatMap((e) => live[e.playlistId]?.find((x) => x.id === e.id) ?? []) ?? [], [found, live]);
  const open = useCallback((e: Entry, rect: DOMRect | null) => useApp.getState().openRecord(e.release, rect, e), []);
  const menu = useCallback((e: Entry): MenuItem[] => [
    { label: 'Open the record', icon: 'up', run: () => open(e, null) }, { label: 'Go to its crate', icon: 'crate', run: () => useApp.getState().toPlaylist(e.playlistId) },
    { label: 'Move to another crate', icon: 'next', run: () => setMoving(e) }, { label: 'Remove', icon: 'trash', line: true, run: () => void usePlaylists.getState().removeEntry(e) },
  ], [open]);
  if (error) return <div className="pl-state"><h2>The search did not work</h2><p>{error}</p></div>;
  if (!found) return <div className="pl-state" aria-busy="true" />;
  return <div className="pl-scroll">
    <p className="pl-found" role="status">{rows.length ? `${plural(rows.length, 'record')} found` : 'Nothing found. Search looks at artist, title, track, label, country and your notes.'}<Button kind="quiet" onClick={onClear}>Back to all crates</Button></p>
    <ul className="pl-list" data-crates="true" aria-label="Found records">{rows.map((e) => <li key={e.id}><EntryRow entry={e} samples={by.get(e.playlistId)?.type === 'samples'} crate={by.get(e.playlistId)} among={rows} onOpen={open} menu={menu} /></li>)}</ul>
    <MoveSheet entry={moving} onClose={() => setMoving(null)} />
  </div>;
}

const dayOf = (iso: string): string => new Date(iso).toLocaleDateString(undefined, { weekday: 'long', day: 'numeric', month: 'long' });
/** What this browser kept by itself, and the way to a file of mine. */
const Copies = ({ list, onPick, onFile }: { list: Copy[]; onPick: (c: Copy) => void; onFile: () => void }) => <div className="pl-restore">
  <h2 className="pl-sheettitle">Restore from a backup</h2>
  <p>This browser keeps a copy of your crates for each day you open the site, 14 at most.</p>
  <ul className="pl-copies">{list.map((c, i) => <li key={c.name}><button type="button" data-first={i === 0 || undefined} onClick={() => onPick(c)}><b>{c.name === 'before-restore' ? 'Before the last restore' : dayOf(c.savedAt)}</b><span>{plural(c.crates, 'crate')}, {plural(c.records, 'record')}</span></button></li>)}</ul>
  <div className="pl-form-end"><Button icon="upload" onClick={onFile}>Choose a file</Button></div>
</div>;

function Restore({ file, now, onClose }: { file: { name: string; data: Backup }; now: { crates: number; records: number }; onClose: () => void }) {
  const [busy, setBusy] = useState(false), [error, setError] = useState<string | null>(null), { data } = file, when = new Date(data.exportedAt);
  const go = async (): Promise<void> => {
    setBusy(true); setError(null);
    try {
      const r = await api.restoreBackup(data), { load } = usePlaylists.getState();
      await load();
      toast(`${plural(r.playlists, 'crate')} and ${plural(r.entries, 'record')} restored`, now.crates ? { label: 'Undo', run: () => { void r.undo().then(load, (e: Error) => toast(e.message)); } } : undefined);
      onClose();
    } catch (e) { setError(`${(e as Error).message} Nothing was changed.`); setBusy(false); }
  };
  return <div className="pl-restore">
    <h2 className="pl-sheettitle">Restore this backup?</h2>
    <p>{file.name}{Number.isNaN(when.getTime()) ? '' : `, saved ${when.toLocaleDateString(undefined, { day: 'numeric', month: 'long', year: 'numeric' })}`}. It has {plural(data.playlists.length, 'crate')} and {plural(data.entries.length, 'record')}.</p>
    <p>{now.crates ? `It replaces the ${plural(now.crates, 'crate')} and ${plural(now.records, 'record')} you have now. You can undo that right after.` : 'You have no crates now, so nothing is replaced.'}</p>
    {error && <p className="pl-error" role="alert">{error}</p>}
    <div className="pl-form-end"><Button data-first onClick={onClose}>Keep what I have</Button><Button kind="main" disabled={busy} onClick={() => void go()}>{now.crates ? 'Replace everything' : 'Restore'}</Button></div>
  </div>;
}
