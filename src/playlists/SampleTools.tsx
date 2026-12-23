import { memo, useEffect, useId, useRef, useState, type FormEvent, type KeyboardEvent, type ReactNode } from 'react';
import { motion } from 'motion/react';
import { api } from '@/engine/api';
import { SAMPLE_TAGS, type Entry, type EntryPatch, type Marker } from '@shared/types';
import type { SampleToolsProps } from '@/props';
import { youtubeSearch } from '@/lib/format';
import { spring, useCalm } from '@/lib/motion';
import { usePlayer } from '@/state/player';
import { toast } from '@/state/toasts';
import { Button, Icon, IconButton } from '@/ui';
import { joinKey, keyName, NOTES, splitKey } from './keys';
import { chooseMarker, entryTitle, loopOf, readTime, showTime, sortMarkers, STATUS_LABEL } from './logic';
import { Segments, StatusMark } from './parts';
import { playEntry, playheadNow, sameItem, useIsCurrent } from './play';
import { findEntry, useEntry, usePlaylists } from './store';
import { addTap, inRange, parseBpm, tempo } from './tempo';
import './playlists.css';

type Change = (p: Omit<EntryPatch, 'playlistId'>, wait?: number) => void;
const TYPING = 600; // ms of quiet before text is sent
const STATUSES = ['to-chop', 'chopped', 'used'] as const;
/** The two markers I loop between, per entry. Kept while the app is open. */
const chosenFor = new Map<string, string[]>();

/** Everything I note down about a saved record. Saves by itself. In a Songs crate only the video and the note are shown. */
export function SampleTools({ entry: given, onChange }: SampleToolsProps) {
  const entry = useEntry(given);
  const type = usePlaylists((s) => s.list.find((p) => p.id === entry.playlistId)?.type ?? 'samples');
  const status = usePlaylists((s) => s.status);
  useEffect(() => { if (status === 'idle') void usePlaylists.getState().load(); }, [status]);
  const blocked = usePlayer((s) => s.state === 'blocked' && sameItem(s.item, entry) && s.item?.video.youtubeId === entry.video?.youtubeId), stuck = !entry.video || blocked;
  const change: Change = (p, wait) => onChange(usePlaylists.getState().patchEntry(entry, p, wait));

  return <div className="pl-tools">
    <Saved id={entry.id} />
    {type === 'samples' && <>
      <Section title="Status"><Segments label="Status" value={entry.status} onPick={(s) => change({ status: s })} options={STATUSES.map((s) => ({ value: s, text: <><StatusMark status={s} />{STATUS_LABEL[s]}</> }))} /></Section>
      {stuck && <VideoHelp entry={entry} blocked={blocked} onVideo={(video) => change({ video })} />}
      {entry.video && <Markers key={entry.id} entry={entry} change={change} onChange={onChange}>{!stuck && <VideoHelp entry={entry} blocked={false} onVideo={(video) => change({ video })} />}</Markers>}
      <Tempo key={`t${entry.id}`} bpm={entry.bpm} change={change} />
      <Key value={entry.musicalKey} change={change} />
      <Section title="Tags"><div className="pl-chips">{SAMPLE_TAGS.map((t) => { const on = entry.tags.includes(t); return <button key={t} type="button" className="pl-chip" aria-pressed={on} onClick={() => change({ tags: on ? entry.tags.filter((x) => x !== t) : SAMPLE_TAGS.filter((x) => x === t || entry.tags.includes(x)) })}>{t}</button>; })}</div></Section>
    </>}
    {type === 'songs' && <VideoHelp entry={entry} blocked={blocked} onVideo={(video) => change({ video })} />}
    <Section title="Note"><textarea className="field" aria-label="Note" rows={3} maxLength={5000} placeholder={type === 'samples' ? 'What would you use it for' : 'Anything worth remembering'} value={entry.note} onChange={(e) => change({ note: e.target.value }, TYPING)} /></Section>
  </div>;
}

const Section = ({ title, aside, children }: { title: string; aside?: ReactNode; children: ReactNode }) => <section className="pl-section" aria-label={title}><header><h4>{title}</h4>{aside}</header>{children}</section>;

function Saved({ id }: { id: string }) {
  const state = usePlaylists((s) => s.saves[id]);
  return <div className="pl-saved" role="status" data-state={state}>
    {state === 'saving' ? 'Saving' : state === 'saved' ? <><Icon name="check" size={16} />Saved</> : state === 'error' ? <>Not saved <button type="button" onClick={() => usePlaylists.getState().retrySave(id)}>Try again</button></> : 'Changes save by themselves'}
  </div>;
}

// ---------- Video ----------
/** Shown when there is nothing to play: what is missing, a search on YouTube and a place to paste a link. */
function VideoHelp({ entry, blocked, onVideo }: { entry: Entry; blocked: boolean; onVideo: (v: Entry['video']) => void }) {
  const [look, setLook] = useState<'looking' | 'none' | 'failed'>('looking');
  const [open, setOpen] = useState(false), [url, setUrl] = useState(''), [error, setError] = useState<string | null>(null), [busy, setBusy] = useState(false);
  const what = entry.track ? 'track' : 'record', missing = !entry.video;
  useEffect(() => {
    if (!missing) return;
    let on = true;
    setLook('looking');
    usePlaylists.getState().findVideo(entry).then((v) => { if (on && !v) setLook('none'); }, () => { if (on) setLook('failed'); });
    return () => { on = false; };
  }, [entry.id, missing]); // eslint-disable-line
  const attach = async (e: FormEvent): Promise<void> => {
    e.preventDefault();
    if (!url.trim() || busy) return;
    setBusy(true); setError(null);
    try { onVideo(await api.setVideo(entry.release.id, entry.track?.key ?? '*', url.trim())); setUrl(''); setOpen(false); toast(`Link saved for this ${what}`); } catch (x) { setError((x as Error).message); }
    setBusy(false);
  };
  if (!missing && !blocked && !open) return <button type="button" className="pl-textbutton" onClick={() => setOpen(true)}>Use another video</button>;
  return <section className="pl-novideo" aria-label="Video">
    {!missing && !blocked ? null : <p>{blocked ? `This video cannot play here. Another upload of the same ${what} might.` : look === 'looking' ? 'Looking for a video on Discogs.' : look === 'failed' ? 'Discogs could not be asked for a video just now.' : `Discogs has no video for this ${what}. Markers need one, so find it on YouTube and paste the link.`}</p>}
    <a className="btn" href={youtubeSearch(entry.release.artist, entryTitle(entry))} target="_blank" rel="noreferrer"><Icon name="external" />Find on YouTube</a>
    <form onSubmit={(e) => void attach(e)}>
      <input className="field" aria-label={`YouTube link for this ${what}`} aria-invalid={!!error} placeholder="Paste a YouTube link" value={url} autoComplete="off" spellCheck={false} onChange={(e) => { setUrl(e.target.value); setError(null); }} />
      <Button type="submit" disabled={!url.trim() || busy}>Use it</Button>
      {open && !missing && !blocked && <IconButton name="close" label="Keep the current video" onClick={() => { setOpen(false); setError(null); }} />}
    </form>
    {error && <p className="pl-error" role="alert">{error}</p>}
  </section>;
}

// ---------- Markers ----------
function Markers({ entry, change, onChange, children }: { entry: Entry; change: Change; onChange: (e: Entry) => void; children?: ReactNode }) {
  const [chosen, setChosenState] = useState<string[]>(() => chosenFor.get(entry.id) ?? []);
  const [fresh, setFresh] = useState<string | null>(null), [typed, setTyped] = useState<string | null>(null), [bad, setBad] = useState(false);
  const isCurrent = useIsCurrent(entry);
  const setChosen = (ids: string[]): void => { chosenFor.set(entry.id, ids); setChosenState(ids); };
  const { markers } = entry;
  // With exactly two markers there is only one loop to choose.
  const pair = chosen.filter((id) => markers.some((m) => m.id === id));
  const picked = markers.length === 2 && pair.length === 0 ? markers.map((m) => m.id) : pair;
  const loop = loopOf(markers, picked);
  const looping = usePlayer((s) => isCurrent && !!s.loop && !!loop && s.loop.from === loop.from && s.loop.to === loop.to);
  const latest = usePlayer((s) => (isCurrent && s.state !== 'idle' ? markers.findLast((m) => m.seconds <= s.time + 0.05)?.id : undefined));

  const add = (seconds: number): void => {
    const m: Marker = { id: crypto.randomUUID(), seconds: Math.round(Math.max(0, seconds) * 10) / 10, note: '' };
    setFresh(m.id);
    change({ markers: sortMarkers([...markers, m]) });
  };
  const edit = (id: string, p: Partial<Marker>, wait?: number): void => {
    const next = markers.map((m) => (m.id === id ? { ...m, ...p } : m)), sorted = p.seconds === undefined ? next : sortMarkers(next);
    change({ markers: sorted }, wait);
    if (looping && p.seconds !== undefined && picked.includes(id)) usePlayer.getState().setLoop(loopOf(sorted, picked));
  };
  const remove = (m: Marker): void => {
    change({ markers: markers.filter((x) => x.id !== m.id) });
    if (looping && picked.includes(m.id)) usePlayer.getState().setLoop(null);
    toast(`Marker at ${showTime(m.seconds)} removed`, { label: 'Undo', run: () => { const now = findEntry(entry.id) ?? entry; if (!now.markers.some((x) => x.id === m.id)) onChange(usePlaylists.getState().patchEntry(now, { markers: sortMarkers([...now.markers, m]) })); } });
  };
  const jump = (m: Marker): void => { void playEntry(entry, { at: m.seconds }); };
  const switchLoop = async (): Promise<void> => {
    if (looping) { usePlayer.getState().setLoop(null); return; }
    if (loop && (await playEntry(entry, { at: loop.from }))) usePlayer.getState().setLoop(loop);
  };
  const choose = (id: string): void => {
    const next = chooseMarker(picked, id);
    setChosen(next);
    if (looping) usePlayer.getState().setLoop(loopOf(markers, next));
  };
  const addTyped = (e: FormEvent): void => { e.preventDefault(); const t = readTime(typed ?? ''); if (t === null) { setBad(true); return; } add(t); setTyped(null); };

  return <Section title="Markers" aside={markers.length > 0 && <span className="pl-aside">{markers.length}</span>}>
    <div className="pl-markadd">
      {typed === null
        ? <><MarkNow entry={entry} onMark={add} /><Button kind="quiet" onClick={() => { setTyped(''); setBad(false); }}>Type a time</Button></>
        : <form onSubmit={addTyped}><input className="field" autoFocus aria-label="Time of the marker" aria-invalid={bad} inputMode="decimal" placeholder="1:42" value={typed} onChange={(e) => { setTyped(e.target.value); setBad(false); }} onKeyDown={(e) => { if (e.key === 'Escape') { e.stopPropagation(); setTyped(null); } }} /><Button type="submit" kind="main">Add</Button><Button kind="quiet" onClick={() => setTyped(null)}>Cancel</Button></form>}
    </div>
    {bad && <p className="pl-error" role="alert">Write the time like 1:42 or 102.</p>}
    {markers.length > 0 && <ul className="pl-markers">{markers.map((m) => <MarkerRow key={m.id} m={m} now={m.id === latest} focus={m.id === fresh} chosen={picked.includes(m.id)} canLoop={markers.length > 1} onPlay={() => jump(m)} onEdit={(p, wait) => edit(m.id, p, wait)} onRemove={() => remove(m)} onChoose={() => choose(m.id)} />)}</ul>}
    {markers.length > 1 && <div className="pl-loop" data-on={looping}>
      <p>{loop ? <>{looping ? 'Looping' : 'Loop'} <b>{showTime(loop.from)}</b> to <b>{showTime(loop.to)}</b></> : picked.length === 2 ? 'Those two are too close to loop.' : picked.length === 1 ? 'Choose one more marker to loop to.' : 'Choose two markers to loop between.'}</p>
      <button type="button" role="switch" aria-checked={looping} aria-label="Loop" className="pl-switch" disabled={!loop} onClick={() => void switchLoop()}><i /><span>{looping ? 'On' : 'Off'}</span></button>
    </div>}
    {children}
  </Section>;
}

function MarkNow({ entry, onMark }: { entry: Entry; onMark: (s: number) => void }) {
  const isCurrent = useIsCurrent(entry);
  const ready = usePlayer((s) => isCurrent && ['playing', 'paused', 'ended'].includes(s.state));
  const time = usePlayer((s) => (ready ? Math.floor(s.time) : 0));
  if (!ready) return <Button icon="play" onClick={() => void playEntry(entry, { at: usePlayer.getState().item && isCurrent ? usePlayer.getState().time : 0 })}>Play it to mark moments</Button>;
  return <Button kind="main" icon="flag" onClick={() => onMark(playheadNow())}>Mark {showTime(time)}</Button>;
}

function MarkerRow({ m, now, focus, chosen, canLoop, onPlay, onEdit, onRemove, onChoose }: { m: Marker; now: boolean; focus: boolean; chosen: boolean; canLoop: boolean; onPlay: () => void; onEdit: (p: Partial<Marker>, wait?: number) => void; onRemove: () => void; onChoose: () => void }) {
  const note = useRef<HTMLInputElement>(null), [editing, setEditing] = useState(false), at = showTime(m.seconds);
  useEffect(() => { if (focus) note.current?.focus(); }, [focus]);
  return <li data-now={now} data-chosen={canLoop && chosen}>
    {editing ? <TimeEdit seconds={m.seconds} onTime={(seconds) => onEdit({ seconds })} onDone={() => setEditing(false)} />
      : <button type="button" className="pl-marktime" aria-label={`Play from ${at}${m.note ? `, ${m.note}` : ''}`} onClick={onPlay}><Icon name="play" size={14} />{at}</button>}
    {!editing && <input ref={note} className="pl-marknote" aria-label={`Note for ${at}`} placeholder="What happens here" value={m.note} maxLength={500} onChange={(e) => onEdit({ note: e.target.value }, TYPING)} onKeyDown={(e) => { if (e.key === 'Enter') e.currentTarget.blur(); }} />}
    {!editing && <span className="pl-markact">
      {canLoop && <IconButton name="loop" label={chosen ? `Take ${at} out of the loop` : `Loop with ${at}`} aria-pressed={chosen} onClick={onChoose} />}
      <IconButton name="edit" label={`Change the time ${at}`} onClick={() => setEditing(true)} />
      <IconButton name="trash" label={`Remove the marker at ${at}`} onClick={onRemove} />
    </span>}
  </li>;
}
/** Type a time, or nudge it by a tenth of a second with the buttons or the up and down arrows. */
function TimeEdit({ seconds, onTime, onDone }: { seconds: number; onTime: (s: number) => void; onDone: () => void }) {
  const [v, setV] = useState(showTime(seconds)), [bad, setBad] = useState(false);
  const nudge = (d: number): void => { const s = Math.max(0, Math.round(((readTime(v) ?? seconds) + d) * 10) / 10); setV(showTime(s)); setBad(false); onTime(s); };
  const done = (): void => { const s = readTime(v); if (s === null) { setBad(true); return; } if (s !== seconds) onTime(s); onDone(); };
  const onKey = (e: KeyboardEvent): void => {
    if (e.key === 'Enter') { e.preventDefault(); done(); } else if (e.key === 'Escape') { e.stopPropagation(); onDone(); } else if (e.key === 'ArrowUp' || e.key === 'ArrowDown') { e.preventDefault(); nudge(e.key === 'ArrowUp' ? 0.1 : -0.1); }
  };
  return <span className="pl-timeedit">
    <IconButton name="minus" label="A tenth of a second earlier" onClick={() => nudge(-0.1)} />
    <input className="field" autoFocus aria-label="Marker time" aria-invalid={bad} value={v} onFocus={(e) => e.target.select()} onChange={(e) => { setV(e.target.value); setBad(false); }} onKeyDown={onKey} />
    <IconButton name="plus" label="A tenth of a second later" onClick={() => nudge(0.1)} />
    <Button onClick={done}>Done</Button>
  </span>;
}

// ---------- Tempo ----------
const editable = (t: EventTarget | null): boolean => t instanceof HTMLElement && (t.isContentEditable || /^(INPUT|TEXTAREA|SELECT)$/.test(t.tagName));

function Tempo({ bpm, change }: { bpm: number | null; change: Change }) {
  const [text, setText] = useState<string | null>(null), [bad, setBad] = useState(false);
  const [taps, setTaps] = useState<number[]>([]), latest = useRef<number[]>([]), [beat, setBeat] = useState(0);
  const calm = useCalm(), hint = useId();
  const found = tempo(taps), send = useRef(change);
  send.current = change;

  const tap = (at: number): void => {
    const next = addTap(latest.current, at);
    if (next === latest.current) return;
    latest.current = next;
    setTaps(next); setBeat((b) => b + 1); setText(null); setBad(false);
    const t = tempo(next);
    // Two or three taps are only a guess. From four on it counts, so a stray T never overwrites a tempo.
    if (next.length >= 4 && t !== null && inRange(t)) send.current({ bpm: t }, 500);
  };
  useEffect(() => {
    const onKey = (e: globalThis.KeyboardEvent): void => { if (e.key.toLowerCase() === 't' && !e.repeat && !e.ctrlKey && !e.metaKey && !e.altKey && !editable(e.target)) { e.preventDefault(); tap(e.timeStamp); } };
    window.addEventListener('keydown', onKey);
    return () => window.removeEventListener('keydown', onKey);
  }, []);
  // The count goes back to the start when I stop tapping.
  useEffect(() => { if (!taps.length) return; const t = setTimeout(() => { latest.current = []; setTaps([]); }, 2100); return () => clearTimeout(t); }, [taps]);

  const commit = (): void => {
    if (text === null) return;
    if (!text.trim()) { setText(null); setBad(false); if (bpm !== null) change({ bpm: null }); return; }
    const n = parseBpm(text);
    if (n === null) { setBad(true); return; }
    setText(null); if (n !== bpm) change({ bpm: n });
  };
  const scale = (f: number): void => { if (bpm !== null) change({ bpm: Math.round(bpm * f * 100) / 100 }); };
  const shown = text ?? (taps.length >= 2 && found !== null ? String(found) : bpm === null ? '' : String(bpm));
  return <Section title="Tempo">
    <div className="pl-tempo">
      <label className="pl-bpm"><input className="field" inputMode="decimal" aria-label="BPM" aria-invalid={bad} placeholder="0" value={shown} onChange={(e) => { setText(e.target.value); setBad(false); }} onBlur={commit} onKeyDown={(e) => { if (e.key === 'Enter') commit(); if (e.key === 'Escape' && text !== null) { e.stopPropagation(); setText(null); setBad(false); } }} /><span>BPM</span></label>
      <Button aria-label="Half the tempo" title="Half the tempo" disabled={bpm === null || !inRange(bpm / 2)} onClick={() => scale(0.5)}>Half</Button>
      <Button aria-label="Double the tempo" title="Double the tempo" disabled={bpm === null || !inRange(bpm * 2)} onClick={() => scale(2)}>Double</Button>
      <motion.button type="button" className="pl-tap" aria-describedby={hint} key="tap"
        onPointerDown={(e) => { if (e.button === 0) tap(e.timeStamp); }}
        onKeyDown={(e) => { if (e.key === ' ' || e.key === 'Enter') { e.preventDefault(); e.stopPropagation(); if (!e.repeat) tap(e.timeStamp); } }} onKeyUp={(e) => { if (e.key === ' ') e.preventDefault(); }}
        whileTap={calm ? undefined : { scale: 0.96 }} transition={spring.snap}>
        <motion.i key={beat} aria-hidden initial={{ opacity: beat ? 0.9 : 0 }} animate={{ opacity: 0 }} transition={{ duration: 0.35 }} /><span>Tap</span>
      </motion.button>
    </div>
    <p className={bad ? 'pl-error' : 'pl-hint'} id={hint} role={bad ? 'alert' : undefined}>{bad ? 'The tempo has to be between 20 and 400.' : taps.length > 0 && taps.length < 4 ? 'Keep tapping.' : 'Tap along here or with the T key.'}</p>
  </Section>;
}

// ---------- Key ----------
const Key = memo(function Key({ value, change }: { value: string | null; change: Change }) {
  const { note, minor } = splitKey(value), [mode, setMode] = useState(minor);
  const isMinor = note ? minor : mode;
  const pickMode = (m: boolean): void => { setMode(m); if (note) change({ musicalKey: joinKey(note, m) }); };
  return <Section title="Key" aside={value ? <span className="pl-aside">{keyName(value)}<button type="button" className="pl-textbutton" onClick={() => change({ musicalKey: null })}>Clear</button></span> : undefined}>
    <Segments label="Major or minor" value={isMinor ? 'minor' : 'major'} options={[{ value: 'major', text: 'Major' }, { value: 'minor', text: 'Minor' }]} onPick={(m) => pickMode(m === 'minor')} />
    <div className="pl-piano" role="group" aria-label="Note">{NOTES.map((n) => <button key={n.note} type="button" data-black={n.black} style={{ gridColumn: `${n.col} / span 2` }} aria-pressed={n.note === note} aria-label={n.flat ? `${n.note} or ${n.flat}` : n.note}
      onClick={() => change({ musicalKey: n.note === note ? null : joinKey(n.note, isMinor) })}><span>{n.note}</span>{n.flat && <small>{n.flat}</small>}</button>)}</div>
  </Section>;
}, (a, b) => a.value === b.value && a.change === b.change);
