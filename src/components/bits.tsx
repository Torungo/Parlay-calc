'use client';
import type { ReactNode } from 'react';
import { inkOn, visible } from '@/lib/client/colors';
import { fmtAmerican } from '@/lib/odds';
import type { Grade, Team } from '@/lib/types';

export function Badge({ t, size = 'md' }: { t: Pick<Team, 'abbr' | 'color' | 'alt'>; size?: 'sm' | 'md' | 'lg' }) {
  const bg = visible(t);
  const s = size === 'lg' ? 'h-14 min-w-16 text-2xl px-2' : size === 'sm' ? 'h-6 min-w-9 text-sm px-1' : 'h-8 min-w-11 text-lg px-1.5';
  return <span className={`num inline-flex shrink-0 items-center justify-center rounded-[5px] ${s}`} style={{ background: bg, color: inkOn(bg) }}>{t.abbr}</span>;
}

export function Mark({ g, children }: { g: Grade | null; children?: ReactNode }) {
  if (!g) return <span className="text-fog">{children ?? 'No line'}</span>;
  const m = { hit: ['\u2713', 'Hit', 'text-hit'], miss: ['\u2715', 'Miss', 'text-miss'], push: ['=', 'Push', 'text-fog'] }[g];
  return <span className={`inline-flex items-center gap-1 font-semibold ${m[2]}`}><span aria-hidden>{m[0]}</span>{m[1]}{children}</span>;
}

export function Btn({ children, onClick, kind = 'plain', disabled, className = '', ...rest }: { children: ReactNode; onClick?: () => void; kind?: 'main' | 'plain' | 'quiet'; disabled?: boolean; className?: string; 'aria-label'?: string; 'aria-pressed'?: boolean }) {
  const k = kind === 'main' ? 'bg-lime text-night font-bold hover:brightness-110' : kind === 'quiet' ? 'text-fog hover:text-chalk underline underline-offset-4 decoration-seam' : 'border border-seam bg-turf text-chalk hover:border-fog';
  return <button type="button" onClick={onClick} disabled={disabled} className={`min-h-11 rounded-md px-3.5 text-[15px] disabled:opacity-45 ${k} ${className}`} {...rest}>{children}</button>;
}

export function Tabs<T extends string>({ value, options, onChange, label }: { value: T; options: { v: T; l: string }[]; onChange: (v: T) => void; label: string }) {
  return (
    <div role="group" aria-label={label} className="inline-flex rounded-md border border-seam bg-field p-0.5">
      {options.map((o) => (
        <button key={o.v} type="button" aria-pressed={value === o.v} onClick={() => onChange(o.v)} className={`min-h-10 rounded-[5px] px-3.5 text-[15px] ${value === o.v ? 'bg-chalk font-bold text-night' : 'text-fog hover:text-chalk'}`}>{o.l}</button>
      ))}
    </div>
  );
}

export const Odds = ({ a }: { a: number | null | undefined }) => <>{fmtAmerican(a)}</>;

export function Empty({ title, children }: { title: string; children?: ReactNode }) {
  return (
    <div className="rounded-lg border border-dashed border-seam px-5 py-8">
      <p className="head text-xl">{title}</p>
      {children && <div className="mt-2 max-w-prose text-fog">{children}</div>}
    </div>
  );
}
export function Problem({ title, children, retry }: { title: string; children?: ReactNode; retry?: () => void }) {
  return (
    <div role="alert" className="rounded-lg border border-miss/50 bg-field px-5 py-5">
      <p className="font-bold"><span aria-hidden>! </span>{title}</p>
      {children && <div className="mt-1 max-w-prose text-fog">{children}</div>}
      {retry && <Btn onClick={retry} className="mt-3">Try again</Btn>}
    </div>
  );
}
