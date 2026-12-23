import { useCallback, useEffect, useId, useLayoutEffect, useMemo, useRef, useState, type FormEvent, type KeyboardEvent, type ReactNode } from 'react';
import { createPortal } from 'react-dom';
import { animate, motion, useMotionValue, useSpring, useTransform } from 'motion/react';
import { WaitLine } from '@/app/WaitLine';
import { api, ApiFailure } from '@/engine/api';
import type { ReleaseCard, ReleaseDetail, Track, Video } from '@shared/types';
import type { RecordViewProps } from '@/props';
import { clock, releasedIn, youtubeSearch } from '@/lib/format';
import { isCalm, spring } from '@/lib/motion';
import { useApp } from '@/state/app';
import { usePlayer, type PlayItem } from '@/state/player';
import { onPasted } from '@/state/videos';
import { Button, Icon, IconButton, PriceSticker, RarityLine } from '@/ui';
import { Disc } from './Disc';
import { Lamp } from './Lamp';
import { SleeveArt } from './SleeveArt';
import './record.css';

const WHOLE = '*';
type Load = { detail: ReleaseDetail | null; error: string | null };
const message = (e: unknown) => (e instanceof ApiFailure ? e.message : 'Something went wrong. Try again.');

/** `children` sits under the header: the sample tools go there when the record comes from a playlist. */
export function RecordView({ card, from, entry, onClose, children }: RecordViewProps & { children?: ReactNode }) {
  const titleId = useId();
  const [{ detail, error }, setLoad] = useState<Load>({ detail: null, error: null });
  const [attempt, setAttempt] = useState(0), [pasting, setPasting] = useState(false), [image, setImage] = useState(0);
  const reload = useCallback(async (signal?: AbortSignal) => {
    try { const d = await api.release(card.id, signal); if (!signal?.aborted) setLoad({ detail: d, error: null }); }
    catch (e) { if (!signal?.aborted) setLoad((l) => ({ ...l, error: message(e) })); }
  }, [card.id]);
  useEffect(() => { const c = new AbortController(); setLoad({ detail: null, error: null }); void reload(c.signal); return () => c.abort(); }, [reload, attempt]);

  // ---------- Playing ----------
  const item = usePlayer((s) => s.item), state = usePlayer((s) => s.state), play = usePlayer((s) => s.play), toggle = usePlayer((s) => s.toggle);
  const mine = item?.release.id === card.id, playingKey = mine ? item.track?.key ?? WHOLE : null;
  const playing = mine && state === 'playing', blocked = mine && state === 'blocked';

  /** Video per track. A link saved with the playlist entry wins over what Discogs suggests. */
  const videos = useMemo(() => {
    const v: Record<string, Video> = {};
    for (const [k, x] of Object.entries(detail?.trackVideos ?? {})) v[k] = x.video;
    if (entry?.video) v[entry.track?.key ?? WHOLE] = entry.video;
    return v;
  }, [detail, entry]);
  const tracks = useMemo(() => detail?.tracks ?? [], [detail]);
  const songs = tracks.filter((t) => !t.heading);
  const queue = useMemo<PlayItem[]>(() => {
    const q = tracks.flatMap((t): PlayItem[] => (!t.heading && videos[t.key] ? [{ release: card, track: { key: t.key, title: t.title, position: t.position, duration: t.duration }, video: videos[t.key] }] : []));
    return q.length ? q : videos[WHOLE] ? [{ release: card, track: null, video: videos[WHOLE] }] : [];
  }, [tracks, videos, card]);
  const extra = useMemo(() => { const used = new Set(Object.values(videos).map((v) => v.youtubeId)); return (detail?.videos ?? []).filter((v) => !used.has(v.youtubeId)); }, [detail, videos]);

  const playTrack = (t: Track) => { if (playingKey === t.key && state !== 'blocked') { toggle(); return; } const it = queue.find((q) => q.track?.key === t.key); if (it) play(it, { queue }); };
  const playVideo = (video: Video) => { if (playingKey === WHOLE && item?.video.youtubeId === video.youtubeId && state !== 'blocked') { toggle(); return; } const it: PlayItem = { release: card, track: null, video }; play(it, { queue: [it] }); };
  const saved: PlayItem | null = entry?.video ? queue.find((q) => q.track?.key === entry.track?.key) ?? { release: card, track: entry.track, video: entry.video } : null;
  const mainItem = saved ?? queue[0];
  const playMain = () => { if (mine && state !== 'blocked') toggle(); else if (mainItem) play(mainItem, { queue: queue.length ? queue : [mainItem] }); };

  const pasted = useCallback((key: string, video: Video) => setLoad((l) => (l.detail ? { ...l, detail: { ...l.detail, trackVideos: { ...l.detail.trackVideos, [key]: { video, source: 'pasted' } } } } : l)), []);
  useEffect(() => onPasted((id, key, video) => { if (id === card.id) pasted(key, video); }), [card.id, pasted]);
  const attach = async (key: string, url: string) => {
    const video = await api.setVideo(card.id, key, url);
    pasted(key, video);
    const p = usePlayer.getState();
    if (p.state === 'blocked' && p.item?.release.id === card.id && (p.item.track?.key ?? WHOLE) === key) p.play({ ...p.item, video }, { queue: p.queue.map((q) => ((q.track?.key ?? WHOLE) === key && q.release.id === card.id ? { ...q, video } : q)) });
  };
  const detach = async (key: string) => { await api.clearVideo(card.id, key); await reload(); }; // brings back the Discogs match, if there was one

  // ---------- Saving ----------
  const requestSave = useApp((s) => s.requestSave);
  const sleeve = useRef<HTMLDivElement>(null);
  const saveRecord = () => requestSave({ card, track: null, video: videos[WHOLE] ?? null, from: sleeve.current?.getBoundingClientRect() ?? null });
  const saveTrack = (t: Track, el: Element) => requestSave({ card, track: t, video: videos[t.key] ?? null, from: el.getBoundingClientRect() });

  // ---------- Motion: from the crate into my hands ----------
  const root = useRef<HTMLDivElement>(null);
  const x = useMotionValue(0), y = useMotionValue(0), scale = useMotionValue(1), tilt = useMotionValue(0), turn = useMotionValue(0), fade = useMotionValue(0), out = useMotionValue(0);
  const start = useRef({ x: 0, y: 0, scale: 1 });
  const leaving = useRef(false);
  const measureStart = useCallback(() => {
    const el = sleeve.current!, b = el.parentElement!.getBoundingClientRect();
    const f = from ?? document.querySelector(`.crate-sleeve[data-current][data-release="${card.id}"]`)?.getBoundingClientRect() ?? null;
    return f && f.width ? { x: f.left + f.width / 2 - (b.left + b.width / 2), y: f.top + f.height / 2 - (b.top + b.height / 2), scale: f.width / b.width } : { x: 0, y: Math.max(120, innerHeight - b.top) * 0.6, scale: 0.8 };
  }, [from, card.id]);
  useLayoutEffect(() => {
    if (isCalm()) { fade.jump(1); out.jump(1); return; }
    start.current = measureStart();
    x.jump(start.current.x); y.jump(start.current.y); scale.jump(start.current.scale); tilt.jump(14); turn.jump(from ? -24 : 0); fade.jump(0); out.jump(0);
    const runs = [animate(x, 0, spring.sheet), animate(y, 0, spring.sheet), animate(scale, 1, { ...spring.sheet, restDelta: 0.001 }), animate(tilt, 0, spring.sheet), animate(turn, 0, spring.sheet), animate(fade, 1, { duration: 0.24 }), animate(out, 1, { ...spring.sheet, delay: 0.26, restDelta: 0.001 })];
    return () => runs.forEach((r) => r.stop());
  }, [card.id]); // eslint-disable-line
  const close = useCallback(() => {
    if (leaving.current) return;
    leaving.current = true;
    setImage(0); // back into the crate with its cover to the front
    if (isCalm()) { onClose(); return; }
    const s = measureStart();
    void animate(out, 0, { ...spring.snap, restDelta: 0.001 });
    void animate(tilt, 14, spring.sheet); void animate(fade, 0, { duration: 0.24, delay: 0.06 });
    void animate(scale, s.scale, { ...spring.lift, delay: 0.05, restDelta: 0.001 }); void animate(x, s.x, { ...spring.lift, delay: 0.05 });
    void animate(y, s.y, { ...spring.lift, delay: 0.05 });
    setTimeout(onClose, 340);
  }, [onClose, measureStart]); // eslint-disable-line

  // ---------- Dialog ----------
  const [before] = useState(() => document.activeElement as HTMLElement | null);
  useEffect(() => {
    root.current?.focus({ preventScroll: true });
    return () => { if (!document.activeElement || document.activeElement === document.body || root.current?.contains(document.activeElement)) before?.focus?.({ preventScroll: true }); };
  }, [before]);
  const onKeyDown = (e: KeyboardEvent) => {
    if (e.key === 'Escape') { e.preventDefault(); e.stopPropagation(); close(); return; }
    if (e.key !== 'Tab') return;
    const all = [...root.current!.querySelectorAll<HTMLElement>('button:not(:disabled),a[href],input,select,textarea,summary,[tabindex="0"]')].filter((n) => n.offsetParent !== null);
    if (!all.length) return;
    const at = document.activeElement, first = all[0], last = all[all.length - 1];
    if (e.shiftKey ? at === first || at === root.current : at === last) { e.preventDefault(); (e.shiftKey ? last : first).focus(); }
  };

  const labels = detail?.labels.length ? detail.labels : card.label ? [{ name: card.label, catno: card.catno }] : [];
  const wholeVideo = videos[WHOLE], anyTrackVideo = songs.some((t) => videos[t.key]);
  return createPortal(
    <div className="rec-root">
      <motion.div className="rec-back" style={{ opacity: fade }} onClick={close}><Lamp src={card.thumb ?? card.cover} className="rec-lamp" /></motion.div>
      <div ref={root} className="rec" role="dialog" aria-modal="true" aria-labelledby={titleId} tabIndex={-1} onKeyDown={onKeyDown}>
        <Stage card={card} detail={detail} sleeveRef={sleeve} motionStyle={{ x, y, scale, rotateX: tilt, rotateY: turn }} out={out} fade={fade} playing={playing} at={image} setAt={setImage} />
        <motion.div className="rec-body" style={{ opacity: fade }}>
          <header className="rec-head">
            <div className="rec-titles">
              <h2 id={titleId} dir="auto" data-long={card.title.length > 48}>{card.title}</h2>
              <p className="rec-artist" dir="auto">{card.artist}</p>
            </div>
            <p className="rec-line">{[card.year ?? 'Year unknown', releasedIn(card.country), labels[0] && [labels[0].name, labels[0].catno].filter(Boolean).join(' ')].filter(Boolean).map((x, i) => <span key={i} dir="auto">{x}</span>)}</p>
            <RarityLine rarity={card.rarity} />
          </header>
          <div className="rec-actions">
            <Button kind="main" onClick={playMain} disabled={!mainItem}><Icon name={playing ? 'pause' : 'play'} />{playing ? 'Pause' : saved ? (entry?.track ? 'Play saved track' : 'Play') : queue.length > 1 ? 'Play all' : queue[0] && !queue[0].track ? 'Play full record' : 'Play'}</Button>
            <Button icon="save" onClick={saveRecord}>Save record</Button>
          </div>
          {detail?.notice && <p className="rec-notice" role="status">{detail.notice}</p>}
          {children && <div className="rec-slot">{children}</div>}

          <section className="rec-tracks" aria-label="Tracks">
            {!detail && !error && <><WaitLine active className="rec-quiet rec-wait" /><TrackGhosts /></>}
            {error && !detail && <div className="rec-error" role="alert"><p>{error}</p><Button onClick={() => setAttempt((n) => n + 1)}>Try again</Button></div>}
            {detail && <>
              {wholeVideo && <Row title="Full record" note={anyTrackVideo ? 'One video with the whole record' : 'There is no video per track, but this one has the whole record'} position="" playable current={playingKey === WHOLE && item?.video.youtubeId === wholeVideo.youtubeId} playing={playing} onPlay={() => playVideo(wholeVideo)} onSave={() => saveRecord()} duration={wholeVideo.seconds ? clock(wholeVideo.seconds) : null}
                video={{ artist: card.artist, title: card.title, pasted: detail.trackVideos[WHOLE]?.source === 'pasted', has: true, blocked: blocked && playingKey === WHOLE, onAttach: (u) => attach(WHOLE, u), onDetach: () => detach(WHOLE) }} />}
              <ol>
                {tracks.map((t) => t.heading ? <li key={t.key} className="rec-heading" dir="auto">{t.title}</li> : <li key={t.key}>
                  <Row title={t.title} note={t.artist} credits={t.credits} position={t.position} duration={t.duration} playable={!!videos[t.key]} current={playingKey === t.key} playing={playing} saved={entry?.track?.key === t.key} onPlay={() => playTrack(t)} onSave={(el) => saveTrack(t, el)}
                    video={{ artist: t.artist ?? card.artist, title: t.title, pasted: detail.trackVideos[t.key]?.source === 'pasted', has: !!videos[t.key], blocked: blocked && playingKey === t.key, onAttach: (u) => attach(t.key, u), onDetach: () => detach(t.key) }} />
                </li>)}
              </ol>
              {!tracks.length && <p className="rec-quiet">Discogs has no track list for this record.</p>}
              {!wholeVideo && <div className="rec-whole"><span>{queue.length ? 'Know a video of the full record?' : 'Discogs has no video for this record.'}</span><VideoTools artist={card.artist} title={card.title} pasted={false} has={false} blocked={false} onAttach={(u) => attach(WHOLE, u)} onDetach={() => detach(WHOLE)} open={pasting} setOpen={setPasting} quiet={false} /></div>}
              {extra.length > 0 && <Fold title={`Other videos on Discogs (${extra.length})`}><ul>{extra.map((v) => <li key={v.youtubeId}><Row title={v.title} note={null} position="" duration={v.seconds ? clock(v.seconds) : null} playable current={mine && item.video.youtubeId === v.youtubeId} playing={playing} onPlay={() => playVideo(v)} /></li>)}</ul></Fold>}
            </>}
          </section>

          <dl className="rec-facts">
            <div><dt>Country</dt><dd>{releasedIn(card.country)}<small>Where this pressing came out. The artist may be from somewhere else.</small></dd></div>
            {labels.length > 0 && <div><dt>{labels.length > 1 ? 'Labels' : 'Label'}</dt><dd>{labels.map((l, i) => <span key={i} dir="auto">{l.name}{l.catno && <em>{l.catno}</em>}</span>)}</dd></div>}
            {card.formats.length > 0 && <div><dt>Format</dt><dd>{card.formats.join(', ')}{detail?.vinyl ? `, ${detail.vinyl.toLowerCase()} vinyl` : ''}</dd></div>}
            {card.genres.length > 0 && <div><dt>Genre</dt><dd>{card.genres.join(', ')}</dd></div>}
          </dl>
          {detail && detail.credits.length > 0 && <Fold title={`Credits (${detail.credits.length})`}><ul className="rec-credits">{detail.credits.map((c, i) => <li key={i}><span>{c.role}</span><b dir="auto">{c.name}</b></li>)}</ul></Fold>}
          {detail?.notes && <Fold title="Notes"><p className="rec-notes" dir="auto">{detail.notes}</p></Fold>}
          {detail && <a className="btn quiet rec-out" href={detail.discogsUrl} target="_blank" rel="noopener"><Icon name="external" />See it on Discogs</a>}
        </motion.div>
        <IconButton name="close" label="Put it back" className="rec-close" onClick={close} />
      </div>
    </div>, document.body);
}

type MV = ReturnType<typeof useMotionValue<number>>;
const HAND = { stiffness: 170, damping: 19, mass: 0.6 }; // a sleeve held between two hands
function Stage({ card, detail, sleeveRef, motionStyle, out, fade, playing, at, setAt }: { at: number; setAt: (i: number) => void; card: ReleaseCard; detail: ReleaseDetail | null; sleeveRef: React.RefObject<HTMLDivElement | null>; motionStyle: Record<'x' | 'y' | 'scale' | 'rotateX' | 'rotateY', MV>; out: MV; fade: MV; playing: boolean }) {
  const images = detail?.images ?? [], n = images.length;
  // The disc follows the sleeve, then slides out of it.
  const slide = useMotionValue('0%');
  useEffect(() => { const f = (v: number) => slide.set(`${v * 64}%`); f(out.get()); return out.on('change', f); }, [out, slide]);

  // Turning the sleeve over: edge on, swap the picture, and round to the front again. A second click picks it up from where it is.
  const [side, setSide] = useState(at), turn = useMotionValue(0), im = images[side];
  useEffect(() => {
    if (at === side) return;
    if (isCalm()) { setSide(at); return; }
    const c = animate(turn, 90, { duration: 0.16 * (1 - Math.abs(turn.get()) / 90) + 0.03, ease: 'easeIn', onComplete: () => { setSide(at); turn.jump(-90); animate(turn, 0, spring.lift); } });
    return () => c.stop();
  }, [at, side, turn]);
  useEffect(() => { const next = images[(at + 1) % Math.max(1, n)]; if (n > 1 && next) { const i = new Image(); i.decoding = 'async'; i.src = next.url; } }, [at, n]); // eslint-disable-line

  // It leans toward the mouse, and the light runs over it.
  const lean = useSpring(0, HAND), tip = useSpring(0, HAND), shine = useTransform(lean, [-11, 11], ['-38%', '38%']);
  const hold = (e: React.PointerEvent<HTMLDivElement>) => {
    if (e.pointerType !== 'mouse' || isCalm()) return;
    const r = e.currentTarget.getBoundingClientRect(), edge = (v: number) => Math.max(-1, Math.min(1, v));
    lean.set(edge(((e.clientX - r.left) / r.width) * 2 - 1) * 11); tip.set(edge(((e.clientY - r.top) / r.height) * 2 - 1) * -9);
  };
  const label = detail?.labels[0] ?? { name: card.label, catno: card.catno };
  return <div className="rec-stage">
    <div className="rec-slotbox" onPointerMove={hold} onPointerLeave={() => { lean.set(0); tip.set(0); }}>
      <motion.div className="rec-carry" style={motionStyle}>
        <motion.div className="rec-tilt" style={{ rotateX: tip, rotateY: lean }}>
          <motion.div className="rec-disc-slide" style={{ x: slide }}><Disc playing={playing} vinyl={detail?.vinyl ?? null} label={label.name} catno={label.catno} title={card.title} /></motion.div>
          <motion.div className="rec-turn" style={{ rotateY: turn }}>
            <div ref={sleeveRef} className="rec-sleeve" data-more={n > 1 || undefined} title={n > 1 ? 'Turn it over' : undefined} onClick={n > 1 ? () => setAt((at + 1) % n) : undefined}>
              <SleeveArt card={card} size="full" priority />
              {side > 0 && im && <img key={im.url} className="rec-image" src={im.url} alt={`Image ${side + 1} of ${n}`} />}
              <span className="rec-paper" />
              <span className="rec-shine"><motion.i style={{ x: shine }} /></span>
              {side === 0 && <PriceSticker rarity={card.rarity} className="rec-price" />}
            </div>
          </motion.div>
        </motion.div>
      </motion.div>
    </div>
    <motion.div className="rec-images" style={{ opacity: fade }}>{n > 1 && <>
      <IconButton name="back" label="Previous image" onClick={() => setAt((at + n - 1) % n)} /><span aria-live="polite">{at + 1} of {n}</span><IconButton name="back" label="Next image" className="rec-flip" onClick={() => setAt((at + 1) % n)} /></>}</motion.div>
  </div>;
}

type VideoProps = { artist: string; title: string; pasted: boolean; has: boolean; blocked: boolean; onAttach: (url: string) => Promise<void>; onDetach: () => Promise<void> };
type RowProps = { title: string; note: string | null; credits?: Track['credits']; position: string; duration: string | null; playable: boolean; current: boolean; playing: boolean; saved?: boolean; onPlay: () => void; onSave?: (el: Element) => void; video?: VideoProps };
function Row({ title, note, credits = [], position, duration, playable, current, playing, saved, onPlay, onSave, video }: RowProps) {
  const row = useRef<HTMLDivElement>(null), on = current && playing;
  const [open, setOpen] = useState(false);
  const swap = video && video.has && !video.pasted && !video.blocked;
  return <div ref={row} className="rec-row" data-current={current} aria-current={current || undefined}>
    {playable ? <button type="button" className="rec-play" aria-label={`${on ? 'Pause' : 'Play'} ${title}`} onClick={onPlay}><span className="rec-pos">{position}</span><Icon name={on ? 'pause' : 'play'} />{on && <span className="rec-bars" aria-hidden><i /><i /><i /></span>}</button> : <span className="rec-play"><span className="rec-pos">{position}</span></span>}
    <div className="rec-what">
      <p className="rec-name" dir="auto">{title}{saved && <em>Saved here</em>}</p>
      {note && <p className="rec-note" dir="auto">{note}</p>}
      {credits.length > 0 && <p className="rec-note">{credits.map((c) => `${c.role} ${c.name}`).join(', ')}</p>}
      {video && <VideoTools {...video} open={open} setOpen={setOpen} quiet={!!swap} />}
    </div>
    {swap ? <IconButton name="link" label={`Use another video for ${title}`} className="rec-swap" aria-expanded={open} onClick={() => setOpen(!open)} /> : <span className="rec-swap" />}
    <span className="rec-time">{duration}</span>
    {onSave ? <IconButton name="save" label={`Save ${title}`} className="rec-keep" onClick={() => onSave(row.current!)} /> : <span className="rec-keep" />}
  </div>;
}

/** Find a video, paste one, change it or take it away again. */
function VideoTools({ artist, title, pasted, has, blocked, onAttach, onDetach, open, setOpen, quiet }: VideoProps & { open: boolean; setOpen: (v: boolean) => void; quiet: boolean }) {
  const [url, setUrl] = useState(''), [busy, setBusy] = useState(false), [error, setError] = useState<string | null>(null);
  const box = useRef<HTMLDivElement>(null);
  // The button that opened the form may be gone by now, so go back to the row's first control.
  const back = () => { const row = box.current?.closest('.rec-row, .rec-tracks'); setTimeout(() => row?.querySelector<HTMLElement>('button, a')?.focus()); };
  const run = async (f: () => Promise<void>) => { setBusy(true); setError(null); try { await f(); setOpen(false); setUrl(''); back(); } catch (e) { setError(message(e)); } finally { setBusy(false); } };
  const submit = (e: FormEvent) => { e.preventDefault(); if (url.trim()) void run(() => onAttach(url.trim())); };
  if (quiet && !open) return null;
  return <div ref={box} className="rec-video" data-blocked={blocked}>
    {blocked && <p role="alert">YouTube will not play this video here. Find another one, or paste a link.</p>}
    {!quiet && <div className="rec-links">
      {(!has || blocked) && <a href={youtubeSearch(artist, title)} target="_blank" rel="noopener">Find on YouTube</a>}
      {pasted && <span>Your link</span>}
      <button type="button" aria-expanded={open} aria-label={`${pasted ? 'Change the' : 'Paste a'} YouTube link for ${title}`} onClick={() => { setOpen(!open); setError(null); }}>{pasted ? 'Change' : 'Paste a link'}</button>
      {pasted && <button type="button" disabled={busy} aria-label={`Remove your link for ${title}`} onClick={() => void run(onDetach)}>Remove</button>}
    </div>}
    {open && <form onSubmit={submit} onKeyDown={(e) => { if (e.key === 'Escape') { e.stopPropagation(); setOpen(false); back(); } }}>
      <input className="field" autoFocus inputMode="url" aria-label={`YouTube link for ${title}`} placeholder="Paste a YouTube link" value={url} onChange={(e) => setUrl(e.target.value)} /><button type="submit" className="btn" disabled={busy || !url.trim()}>{busy ? 'Saving' : 'Attach'}</button></form>}
    {error && <p className="rec-bad" role="alert">{error}</p>}
  </div>;
}

const Fold = ({ title, children }: { title: string; children: ReactNode }) => <details className="rec-fold"><summary><Icon name="down" />{title}</summary>{children}</details>;
const TrackGhosts = () => <div className="rec-ghosts" role="status"><span className="sr">Loading the track list</span>{[62, 48, 71, 40, 57, 66].map((w, i) => <i key={i} style={{ width: `${w}%`, animationDelay: `${i * 90}ms` }} />)}</div>;
