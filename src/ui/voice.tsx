import { useEffect, useLayoutEffect, useMemo, useRef, useState, type KeyboardEvent, type PointerEvent, type RefObject } from 'react';
import { byId, matchCountries } from '@shared/countries';
import { fold } from '@shared/countries/search';
import { DECADES, GENRES, words, type CountryId, type Filters } from '@shared/types';
import { mood, type Tones } from '../core/mood';
import { go, useStore } from '../core/store';
import * as records from '../records';
import { CAP, Lettering, rest, type How } from './lettering';
import { advance, setBlock, setColumn, type Block, type Line } from './set';
import type { Size } from './size';
import { inPlace, num, sentence } from './words';

/** Something the big lines say. `on` makes each of them a control. */
export type Say = { lines: string[]; most?: number | readonly number[]; loud?: readonly number[]; on?: { label: string; press: () => void; /** It turns into a reel. */ turns?: boolean; open?: boolean; /** The color of my crate. */ color?: string }[]; dim?: (part: number) => boolean; /** Taller than the usual rectangle: then it scrolls, with this part in view. */ tall?: number; at?: number; /** The last line runs through these first. */ spin?: readonly string[] };
/** Where a line comes from that I just chose in a reel. The next change of the big lines uses it up. */
export type From = RefObject<Extract<How, { way: 'settle' }> | null>;

const spanOf = (b: Block, part: number): { top: number; foot: number } => { const l = b.lines.filter((x) => x.part === part); return { top: l[0].y - CAP * l[0].size, foot: l[l.length - 1].y }; };

const MOST = [2, 3, 2];
export const prepare = (lines: string[], size: Size, loud?: readonly number[]): Block => setBlock(lines, { width: size.W, height: size.H, most: MOST, loud });

/** The voice of the site: a block of lines, all exactly as wide as the block, always in the same place. */
export function Voice({ say, size, dir, from, calm }: { say: Say; size: Size; dir: 1 | -1; from: From; calm: boolean }) {
  const root = useRef<HTMLDivElement>(null), art = useRef<Lettering | null>(null), was = useRef(size);
  const key = say.lines.join('\n'), block = useMemo(() => setBlock(say.lines, { width: size.W, height: say.tall ?? size.H, most: say.most ?? MOST, loud: say.loud }), [key, size.W, size.H, say.tall, String(say.most)]); // eslint-disable-line
  // More lines than there is room for: they scroll, and the one that matters stays in view.
  const box = useRef<HTMLDivElement>(null), room = size.base - (size.wide ? 84 : 110), long = !!say.tall && say.tall > room;
  useLayoutEffect(() => {
    const how: How = calm || was.current !== size ? { way: 'cut' } : say.spin ? { way: 'spin', through: say.spin, seconds: 1.9 } : from.current ?? { way: 'stretch' };
    if (art.current?.root !== root.current) art.current = new Lettering(root.current!);
    art.current!.set(block, size.W, dir, how); was.current = size; from.current = null;
  }, [block, long]); // eslint-disable-line
  useLayoutEffect(() => { art.current!.dim(say.dim ?? (() => false)); });
  useLayoutEffect(() => { if (long && say.at !== undefined) { const p = spanOf(block, say.at), b = box.current!; b.scrollTop = b.scrollHeight - HANG + (p.top + p.foot) / 2 - room / 2; } }, [long, say.at, block]); // eslint-disable-line
  const lines = (
    <>
      <div className="ink" ref={root} aria-hidden="true" />
      {say.on ? say.on.map((c, i) => {
        const s = spanOf(block, i), pad = size.W * 0.0085;
        return <button key={i} className="line" data-line={i} aria-label={c.label} aria-haspopup={c.turns ? 'listbox' : undefined} aria-expanded={c.turns ? c.open ?? false : undefined} style={{ bottom: -s.foot - pad, height: s.foot - s.top + 2 * pad }}
          onClick={c.press}>{c.turns && <Mark />}{c.color && <i className="tab" style={{ background: c.color }} />}</button>;
      }) : <h2 className="sr" tabIndex={-1} data-home>{say.lines.join(', ')}</h2>}
    </>
  );
  return long ? <div key="long" className="voice long" ref={box} style={{ height: room + HANG, top: size.base - room }}><div style={{ height: say.tall! + HANG + 20 }}><div className="foothold" style={{ bottom: HANG }}>{lines}</div></div></div> : <div key="short" className="voice" style={{ height: size.H }}>{lines}</div>;
}
/** Room below the last line of a list that scrolls. */
const HANG = 22;
/** Says: this line can be turned. */
const Mark = () => <svg className="mark" viewBox="0 0 10 18" aria-hidden="true"><path d="M1.5 6.5 5 3l3.5 3.5M1.5 11.5 5 15l3.5-3.5" /></svg>;

/** A line that has turned into a reel of all the lines it could be. The one that is set now stays where it was, the others open above and below it. */
export function Reel({ kind, size, from, calm }: { kind: 'genre' | 'decade'; size: Size; from: From; calm: boolean }) {
  const filters = useStore((s) => s.filters), country = useStore((s) => s.country), planet = useStore((s) => s.view === 'planet'), first = useRef(filters), box = useRef<HTMLDivElement>(null);
  const { values, texts, counts } = useMemo(() => {
    const f = first.current, c = records.choices(country, f), all = { ...f, [kind]: null } as Filters, any = country ? records.count(country, all) : records.total(all);
    return kind === 'genre' ? { values: [null, ...GENRES.keys()] as (number | null)[], texts: [null, ...GENRES.keys()].map(words.genre), counts: [any, ...c.genres] } : { values: [null, ...DECADES] as (number | null)[], texts: [null, ...DECADES].map(words.decade), counts: [any, ...c.decades] };
  }, [kind, country]);
  const W = size.wide ? size.W : size.W - 50; // on a phone the counts need a column of their own
  const part = kind === 'genre' ? 0 : 1, start = Math.max(0, values.indexOf(first.current[kind]));
  const here = useMemo(() => setBlock(sentence(first.current, country), { width: size.W, height: size.H, most: 1 }).lines[part], [size, country, part]);
  const col = useMemo(() => setColumn(texts, W, { index: start, size: here.size }, W * (size.wide ? 0.13 : 0.16)), [texts, W, size, start, here]);
  const [at, setAt] = useState(start), slot = size.wide ? size.base + here.y : Math.round(size.h * 0.42), y0 = col.lines[0].y, end = col.lines[col.lines.length - 1].y, drag = useRef<{ y: number; top: number; moved: boolean } | null>(null);
  const goTo = (i: number, smooth = true): void => { box.current?.scrollTo({ top: col.lines[i].y - y0, behavior: smooth && !calm ? 'smooth' : 'instant' }); };
  useLayoutEffect(() => { goTo(start, false); box.current!.focus({ preventScroll: true }); if (!calm) box.current!.animate([{ clipPath: `inset(${slot - here.size}px -200px ${size.h - slot - here.size * 0.3}px -40px)` }, { clipPath: 'inset(0px -200px 0px -40px)' }], { duration: 420, easing: 'cubic-bezier(0.2, 0.9, 0.25, 1)' }); }, []); // eslint-disable-line
  // The room and the planet already show what I point at, before I choose it.
  useEffect(() => {
    const t = setTimeout(() => { if (planet) go.peek({ ...first.current, [kind]: values[at] }); if (kind === 'genre') mood.aim(values[at] === null ? null : hueTones(GENRES[values[at]!].hue)); }, 90);
    return () => clearTimeout(t);
  }, [at]); // eslint-disable-line
  // Closed without a choice: everything is as it was before. Only when I went to a country meanwhile, what the planet showed is what I got.
  const picked = useRef(false);
  useEffect(() => () => { if (!picked.current && useStore.getState().view !== 'crate') go.peek(first.current); const { view, filters: f } = useStore.getState(); if (view === 'planet') mood.aim(f.genre === null ? null : hueTones(GENRES[f.genre].hue)); }, []);

  const pick = (i: number): void => {
    if (!counts[i] && i) return;
    picked.current = true;
    const l = col.lines[i]; from.current = { way: 'settle', part, y: slot + (l.y - y0) - (box.current?.scrollTop ?? 0) - size.base, size: l.size };
    go.peek(first.current); if (values[i] === first.current[kind]) go.panel(null); else go.filter({ [kind]: values[i] });
  };
  const step = (by: number): void => { let i = at + by; while (i > 0 && i < values.length && !counts[i]) i += by; if (i >= 0 && i < values.length) { setAt(i); goTo(i); } };
  const typed = useRef({ text: '', at: 0 });
  const onKey = (e: KeyboardEvent): void => {
    if (e.key === 'ArrowDown') step(1); else if (e.key === 'ArrowUp') step(-1); else if (e.key === 'Home') { setAt(0); goTo(0); } else if (e.key === 'End') { setAt(values.length); step(-1); }
    else if (e.key === 'Enter' || e.key === ' ') pick(at); else if (e.key === 'Tab') { go.back(); return; }
    else if (e.key.length === 1 && !e.ctrlKey && !e.metaKey && !e.altKey) {
      const t = typed.current; t.text = e.timeStamp - t.at > 900 ? e.key : t.text + e.key; t.at = e.timeStamp;
      const q = fold(t.text), i = texts.findIndex((x, n) => (counts[n] || !n) && fold(x).split(' ').some((w) => w.startsWith(q))); if (i >= 0) { setAt(i); goTo(i); }
    } else return;
    e.preventDefault(); e.stopPropagation();
  };
  // Touch and wheel scroll it by themselves. A mouse can take hold of it too.
  const down = (e: PointerEvent): void => { if (e.pointerType === 'mouse' && e.button === 0) drag.current = { y: e.clientY, top: box.current!.scrollTop, moved: false }; };
  const move = (e: PointerEvent): void => { const d = drag.current; if (!d) return; if (Math.abs(e.clientY - d.y) > 5) { d.moved = true; box.current!.setPointerCapture(e.pointerId); } if (d.moved) box.current!.scrollTop = d.top - (e.clientY - d.y); };
  return (
    <div className="reel" ref={box} role="listbox" tabIndex={-1} aria-label={kind === 'genre' ? 'Music' : 'Years'} aria-activedescendant={`reel-${at}`} onKeyDown={onKey} onPointerDown={down} onPointerMove={move} onPointerUp={() => setTimeout(() => { drag.current = null; })}
      onClick={(e) => { if (e.target === e.currentTarget && !drag.current?.moved) go.panel(null); }}>
      <div className="reel-in" style={{ height: slot + (end - y0) + (size.h - slot) }}>
        {col.lines.map((l, i) => (
          <button key={i} id={`reel-${i}`} role="option" tabIndex={-1} aria-selected={i === start} disabled={!counts[i] && i > 0} data-at={i === at || undefined} aria-label={`${texts[i]}, ${num(counts[i])}`}
            style={{ top: slot + l.y - y0 - CAP * l.size - W * 0.012, height: CAP * l.size + W * 0.024 }} onPointerEnter={(e) => { if (e.pointerType === 'mouse' && !drag.current) setAt(i); }} onClick={() => { if (!drag.current?.moved) pick(i); }}>
            <span className="glyphs" style={rest({ ...l, y: CAP * l.size + W * 0.012 })}>{l.text}</span><span className="count" style={{ left: W }}>{num(counts[i])}</span>
          </button>
        ))}
      </div>
    </div>
  );
}
/** A genre's color as the light in the room: itself, a darker one, a lighter one. */
const tones = new Map<number, Tones>();
const hueTones = (hue: number): Tones => { let t = tones.get(hue); if (!t) { const part = (k: number) => [16, 8, 0].reduce((n, s) => n | Math.min(255, Math.round(((hue >> s) & 255) * k)) << s, 0); t = [hue, part(0.45), part(1.35)]; tones.set(hue, t); } return t; };

/** The third line as a search. I type, the best match completes itself in the line, and the planet turns to it. */
export function Place({ size, calm }: { size: Size; calm: boolean }) {
  const filters = useStore((s) => s.filters), country = useStore((s) => s.country), planet = useStore((s) => s.view === 'planet');
  const [q, setQ] = useState(''), [at, setAt] = useState(0), [caret, setCaret] = useState(0), input = useRef<HTMLInputElement>(null), root = useRef<HTMLDivElement>(null), art = useRef<Lettering | null>(null), dim = useRef<HTMLDivElement>(null);
  const found = useMemo(() => {
    if (fold(q)) return matchCountries(q).slice(0, 6).map((m) => ({ id: m.country.id, via: m.via && fold(m.via) !== fold(m.country.name) ? (m.kind === 'past' ? `was ${m.via}` : m.via) : null, count: records.count(m.country.id, filters) }));
    const near = country ? byId[country].neighbors : Object.keys(byId); return near.filter((id) => id !== country).map((id) => ({ id, via: null, count: records.count(id, filters) })).filter((x) => x.count).sort((a, b) => b.count - a.count).slice(0, 6);
  }, [q, filters, country]);
  const best = found[at] as (typeof found)[number] | undefined, name = best ? byId[best.id].name : '', ends = q && best && fold(name).startsWith(fold(q));
  // The line shows the country's own spelling as far as I typed it, and the rest of it dimmed.
  const lead = best ? inPlace(best.id).slice(0, -name.length) : 'in ', shown = q ? (ends ? lead + name : `in ${q}`) : 'in which country', until = q ? (ends ? lead.length + Math.min(name.length, Math.min(q.length, caret)) : 3 + caret) : 3;
  const [a, b] = sentence(filters, country), block = useMemo(() => setBlock([a, b, shown], { width: size.W, height: size.H, most: 1 }), [a, b, shown, size]), l = block.lines[2];
  const x = Math.max(0, advance(shown.slice(0, until), l.size, l.wdth) * l.pull - l.shift);
  useLayoutEffect(() => { (art.current ??= new Lettering(root.current!)).set(block, size.W, 1, calm ? { way: 'cut' } : { way: 'stretch' }); art.current.dim((p) => p < 2); }, [block]); // eslint-disable-line
  useLayoutEffect(() => { const s = root.current!.querySelector<HTMLElement>('[data-part="2"]:last-of-type'); if (s) s.style.setProperty('--typed', `${advance(shown.slice(0, q ? (ends ? lead.length + q.length : shown.length) : 3), l.size, l.wdth)}px`); });
  useLayoutEffect(() => { input.current!.focus({ preventScroll: true }); }, []);
  useEffect(() => { if (!best || (!q && !at)) { if (planet) go.hover(null); return; } if (planet) go.hover(best.id); else records.prefetch(best.id); }, [best?.id, q]); // eslint-disable-line
  useEffect(() => () => { if (useStore.getState().view === 'planet') go.hover(null); }, []);
  const take = (id: CountryId | undefined): void => { if (id) go.visit(id); };
  const onKey = (e: KeyboardEvent): void => {
    if (e.key === 'ArrowDown' || e.key === 'ArrowUp') { e.preventDefault(); setAt((i) => Math.max(0, Math.min(found.length - 1, i + (e.key === 'ArrowDown' ? 1 : -1)))); }
    else if (e.key === 'Enter') { e.preventDefault(); if (q || at) take(best?.id); } else if (e.key === 'Tab') { e.preventDefault(); if (ends) { setQ(name); setCaret(name.length); } }
  };
  return (
    <div className="seek">
      <div className="voice" style={{ height: size.H }}>
        <div className="ink" ref={root} aria-hidden="true" />
        <div ref={dim} className="caret" key={caret + q} aria-hidden="true" style={{ transform: `translate(${x}px, ${l.y - CAP * l.size * 1.1}px)`, height: CAP * l.size * 1.2, width: Math.max(3, size.W * 0.006) }} />
        <input ref={input} value={q} role="combobox" aria-label="Which country" aria-expanded="true" aria-controls="places" aria-activedescendant={best ? `place-${best.id}` : undefined} autoComplete="off" autoCorrect="off" spellCheck={false} enterKeyHint="go"
          onChange={(e) => { setQ(e.target.value.slice(0, 40)); setCaret(e.target.selectionStart ?? e.target.value.length); setAt(0); }} onSelect={(e) => setCaret(e.currentTarget.selectionStart ?? 0)} onKeyDown={onKey} style={{ height: l.size * 0.9 }} />
      </div>
      <ul className="places" id="places" role="listbox" aria-label="Countries">
        {country && !q && <li><button onClick={() => go.home()}><b>Anywhere</b><i>back to the planet</i></button></li>}
        {found.map((f, i) => (
          <li key={f.id} role="option" id={`place-${f.id}`} aria-selected={i === at}><button tabIndex={-1} data-at={(i === at && (!!q || at > 0)) || undefined} data-none={!f.count || undefined} onPointerMove={() => setAt(i)} onClick={() => take(f.id)}>
            <b>{byId[f.id].name}</b>{f.via && <i>{f.via}</i>}<span>{num(f.count)}</span></button></li>
        ))}
        {q && !found.length && <li className="none">No country has that name.</li>}
        {!q && <li className="none">Type a name. Old ones work too: Zaire, Burma, Yugoslavia.</li>}
      </ul>
    </div>
  );
}
export type { Line };
