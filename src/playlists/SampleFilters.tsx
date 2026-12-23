import { useState } from 'react';
import { SAMPLE_TAGS, type Entry, type EntryQuery } from '@shared/types';
import { Icon } from '@/ui';
import { ALL_KEYS, keyName } from './keys';
import { STATUS_LABEL } from './logic';
import { Segments, StatusMark } from './parts';

type Props = { q: EntryQuery; onChange: (p: Partial<EntryQuery>) => void; /** for counts, and so only keys that occur are offered */ entries: Entry[] };
const STATUSES = ['to-chop', 'chopped', 'used'] as const;
const readBpm = (v: string): number | undefined => (/^\d{1,3}([.,]\d+)?$/.test(v.trim()) ? Number(v.trim().replace(',', '.')) : undefined);

/** Status, tags, key and tempo. On a phone only the status shows until I ask for the rest. */
export function SampleFilters({ q, onChange, entries }: Props) {
  const [open, setOpen] = useState(false), [lo, setLo] = useState(q.bpmMin?.toString() ?? ''), [hi, setHi] = useState(q.bpmMax?.toString() ?? '');
  const count = (s: Entry['status']): number => entries.filter((e) => e.status === s).length;
  const keys = ALL_KEYS.filter((k) => k === q.key || entries.some((e) => e.musicalKey === k));
  const extra = [q.tag, q.key, q.bpmMin ?? q.bpmMax].filter((x) => x !== undefined).length;
  // The lower number is always the minimum, whichever box it is in.
  const bpm = (a: string, b: string): void => { const [x, y] = [readBpm(a), readBpm(b)]; onChange(x !== undefined && y !== undefined && x > y ? { bpmMin: y, bpmMax: x } : { bpmMin: x, bpmMax: y }); };
  if (lo && hi && q.bpmMin === undefined && q.bpmMax === undefined && readBpm(lo) !== undefined) { setLo(''); setHi(''); } // cleared from outside
  return <div className="pl-filters" role="group" aria-label="Filter samples">
    <Segments label="Status" value={q.status ?? 'all'} onPick={(v) => onChange({ status: v === 'all' ? undefined : v })}
      options={[{ value: 'all' as const, text: 'All' }, ...STATUSES.map((s) => ({ value: s, text: <><StatusMark status={s} />{STATUS_LABEL[s]}<small>{count(s)}</small></> }))]} />
    <button type="button" className="btn pl-morefilters" aria-expanded={open} onClick={() => setOpen(!open)}><Icon name="filter" />{extra ? `${extra} more` : 'More'}</button>
    <div className="pl-filterrest" data-open={open}>
      <div className="pl-chips" role="group" aria-label="Tag">{SAMPLE_TAGS.map((t) => <button key={t} type="button" className="pl-chip" aria-pressed={q.tag === t} onClick={() => onChange({ tag: q.tag === t ? undefined : t })}>{t}</button>)}</div>
      <select className="field pl-keyselect" aria-label="Key" value={q.key ?? ''} onChange={(e) => onChange({ key: e.target.value || undefined })}><option value="">Any key</option>{keys.map((k) => <option key={k} value={k}>{keyName(k)}</option>)}</select>
      <span className="pl-bpmrange"><input className="field" inputMode="decimal" aria-label="Lowest BPM" placeholder="BPM" value={lo} onChange={(e) => { setLo(e.target.value); bpm(e.target.value, hi); }} /><span>to</span><input className="field" inputMode="decimal" aria-label="Highest BPM" placeholder="BPM" value={hi} onChange={(e) => { setHi(e.target.value); bpm(lo, e.target.value); }} /></span>
    </div>
  </div>;
}
