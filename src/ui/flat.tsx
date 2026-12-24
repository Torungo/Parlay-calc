/** The picture for browsers without 3D: the planet as an index of countries that glow like it does, the crate as a wall of covers, a record as its cover. The words next to it are the same. */
import './flat.css';
import { memo, useEffect, useMemo, useRef, useState } from 'react';
import { useShallow } from 'zustand/react/shallow';
import { byId, COUNTRIES } from '@shared/countries';
import { cropOf, findSquare, PICTURE_H, PICTURE_W, tonesOf, type Square } from '@shared/cover';
import type { Rec, Tones, Track } from '@shared/types';
import { asLight, css, mood } from '../core/mood';
import { go, useStore } from '../core/store';
import * as records from '../records';
import { rest } from './lettering';
import { setBlock } from './set';
import { columnsOf, num, pressing, voiceOf } from './words';

/** What was found out about pictures whose square is not known: where it is, and its colors. */
const seen = new Map<string, { crop: Square; tones: Tones }>();
function look(rec: Rec, img: HTMLImageElement): { crop: Square; tones: Tones } | null {
  const known = seen.get(rec.video!); if (known) return known;
  try {
    const c = document.createElement('canvas'); c.width = PICTURE_W; c.height = PICTURE_H; const p = c.getContext('2d')!; p.drawImage(img, 0, 0, PICTURE_W, PICTURE_H);
    const { data } = p.getImageData(0, 0, PICTURE_W, PICTURE_H), crop = rec.crop === null ? findSquare(data) : cropOf(rec.crop), found = { crop, tones: tonesOf(data, PICTURE_W, crop) }; seen.set(rec.video!, found); return found;
  } catch { return null; } // the picture may not be read: then the middle of it has to do
}
export function Cover({ rec, front, lazy }: { rec: Rec; front?: boolean; lazy?: boolean }) {
  const src = records.pictureUrl(rec), [bad, setBad] = useState(false), [found, setFound] = useState(rec.video ? seen.get(rec.video) ?? null : null), [x, y, s] = rec.crop !== null ? cropOf(rec.crop) : found?.crop ?? cropOf(0), tones = rec.tones ?? found?.tones ?? null;
  useEffect(() => { if (front) mood.aim(tones); }, [front, tones]);
  if (!src || bad) return <Plain rec={rec} />;
  // YouTube answers a missing picture with a tiny grey one.
  return <span className="cover" style={{ background: tones ? css(tones[0]) : undefined }}><img src={src} alt="" crossOrigin="anonymous" loading={lazy ? 'lazy' : undefined} decoding="async" style={{ width: `${(PICTURE_W / s) * 100}%`, left: `${(-x / s) * 100}%`, top: `${(-y / s) * 100}%` }}
    onError={() => setBad(true)} onLoad={(e) => { if (e.currentTarget.naturalWidth < 200) setBad(true); else if (rec.crop === null || (front && !rec.tones)) setFound(look(rec, e.currentTarget)); }} /></span>;
}
/** No picture: the plain printed sleeve of a small label. */
const PAPER = [['#e9dcc0', '#1c1a17'], ['#d8472b', '#f4e6cb'], ['#1f3b4d', '#f0c64a'], ['#e3b23c', '#26201a'], ['#2f5d50', '#f1e4c8'], ['#1b1a19', '#e86a3a']] as const;
function Plain({ rec }: { rec: Rec }) {
  const [paper, ink] = PAPER[rec.id % PAPER.length], b = useMemo(() => setBlock(voiceOf(rec).slice(0, 2), { width: 176, height: 150, loud: [1, 1.3] }), [rec]), top = rec.id % 3 === 0;
  return <svg className="cover" viewBox="0 0 200 200" aria-hidden="true" style={{ background: paper }}>{b.lines.map((l, i) => { const { fontSize, fontVariationSettings } = rest(l); return <text key={i} fill={ink} transform={`translate(${12 - l.shift} ${(top ? 12 + b.height : 188) + l.y}) scale(${l.pull} 1)`} style={{ fontSize, fontVariationSettings }}>{l.text}</text>; })}</svg>;
}
/** What the turned sleeve shows. */
function Back({ rec }: { rec: Rec }) {
  const [tracks, setTracks] = useState<Track[] | null>(null); useEffect(() => { let on = true; records.tracksOf(rec).then((t) => { if (on) setTracks(t); }, () => {}); return () => { on = false; }; }, [rec]);
  return <span className="cover back">{tracks && columnsOf(tracks).map((c, i) => <span key={i}>{c.map((t, k) => <span key={k}><i>{t.position}</i> {t.title}</span>)}</span>)}<b>{[pressing(rec), rec.year].filter(Boolean).join(', ')}</b></span>;
}

export function Flat() {
  const s = useStore(useShallow((s) => ({ view: s.view, deck: s.deck, front: s.front, turned: s.turned, deckId: s.deckId, picking: s.panel === 'genre' || s.panel === 'decade' }))), box = useRef<HTMLDivElement>(null), rec = s.deck[s.front];
  useEffect(() => { box.current?.scrollTo(0, 0); }, [s.view === 'planet', s.deckId]); // eslint-disable-line
  useEffect(() => { box.current?.querySelector('[data-front]')?.scrollIntoView({ block: 'nearest', behavior: 'smooth' }); }, [s.front]);
  useEffect(() => { if (s.view === 'planet' && !s.picking) mood.aim(null); }, [s.view, s.picking]);
  return (
    <div className="flat" ref={box} data-one={s.view === 'record' || undefined}>
      {s.view === 'planet' ? <Index />
        : s.view === 'record' && rec ? <button className="one" onClick={go.turn} aria-label={s.turned ? 'Turn it back' : 'Turn it over'}>{s.turned ? <Back rec={rec} /> : <Cover key={rec.id} rec={rec} front />}</button>
          : <ul className="covers">{s.deck.map((r, i) => <One key={r.id} rec={r} i={i} front={i === s.front} />)}</ul>}
    </div>
  );
}
const One = memo(function One({ rec, i, front }: { rec: Rec; i: number; front: boolean }) {
  return <li><button data-front={front || undefined} aria-current={front || undefined} aria-label={voiceOf(rec).join(', ')} onClick={() => (front ? go.pull() : go.front(i))}><Cover rec={rec} front={front} lazy={i > 11} /></button></li>;
});
/** All countries, by continent. The more there is to find, the brighter; the color is the one most covers from there share. */
function Index() {
  const filters = useStore((s) => s.filters), ready = useStore((s) => s.ready), level = useMemo(() => (ready ? records.levels(filters) : null), [ready, filters]);
  const color = (i: number): string | undefined => { const l = level?.[i] ?? 0, hue = records.hue(COUNTRIES[i].id, filters); return l ? css(asLight(hue ?? 0xb8a890, 0.5 + 0.4 * l, 0.05)) : undefined; };
  return <nav className="index" aria-label="Countries">{REGIONS.map(([region, name]) => <section key={region}><h2>{name}</h2><ul>{COUNTRIES.map((c, i) => c.region === region && <li key={c.id}>
    <button onClick={() => go.visit(c.id)} onPointerEnter={(e) => { if (e.pointerType === 'mouse') go.hover(c.id); }} onPointerLeave={() => go.hover(null)} onFocus={(e) => { if (e.currentTarget.matches(':focus-visible')) go.hover(c.id); }} style={{ color: color(i) }}><b>{byId[c.id].name}</b><span>{num(records.count(c.id, filters))}</span></button></li>)}</ul></section>)}</nav>;
}
const REGIONS = (['Africa', 'Americas', 'Asia', 'Europe', 'Oceania'] as const).map((r) => [r, r === 'Americas' ? 'The Americas' : r] as const);
