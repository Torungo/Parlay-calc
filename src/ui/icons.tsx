/** One icon family: 20px grid, 1.6 stroke, square caps. Add nothing elsewhere; ask the lead. */
import type { SVGProps } from 'react';
const P: Record<string, string> = {
  play: 'M6 4.2v11.6L15.5 10z', pause: 'M6 4v12M14 4v12', prev: 'M5 4v12M15.5 4.5 8 10l7.5 5.5z', next: 'M15 4v12M4.5 4.5 12 10l-7.5 5.5z',
  search: 'M9 14.5A5.5 5.5 0 1 0 9 3.5a5.5 5.5 0 0 0 0 11zM13 13l4 4', close: 'M4.5 4.5l11 11M15.5 4.5l-11 11', save: 'M4 7h12v9H4zM6 7V4.5h8V7M10 9.5v4M8 11.5h4',
  crate: 'M3 7h14v9.5H3zM5 7l1-3.5h8L15 7M3 11h14', dig: 'M10 3v10M5.5 9 10 13.5 14.5 9M4 17h12', globe: 'M10 17a7 7 0 1 0 0-14 7 7 0 0 0 0 14zM3 10h14M10 3c2.4 2 3.4 4.400 3.400 7S12.400 15 10 17c-2.400-2-3.400-4.400-3.400-7S7.600 5 10 3z',
  again: 'M16 10a6 6 0 1 1-2-4.500M14.500 2.500V6H11', plus: 'M10 4v12M4 10h12', minus: 'M4 10h12', check: 'M4 10.500 8 14.500 16 5.500', undo: 'M7 4 3.500 7.500 7 11M4 7.500h8a4.500 4.500 0 0 1 0 9H8', drag: 'M7 5v.01M7 10v.01M7 15v.01M13 5v.01M13 10v.01M13 15v.01',
  edit: 'M4 16l.8-3.600L13 4.200l2.800 2.800-8.200 8.200z', trash: 'M4 6h12M8 6V4h4v2M5.500 6l.7 10.500h7.600L14.500 6', copy: 'M7 7h9v9H7zM13 7V4H4v9h3', loop: 'M5 12V8.500A2.500 2.500 0 0 1 7.500 6H15M12.500 3.500 15 6l-2.500 2.500M15 8v3.500a2.500 2.500 0 0 1-2.500 2.500H5M7.500 16.500 5 14l2.500-2.500',
  link: 'M8 12l4-4M7 9.500 5 11.500a2.500 2.500 0 0 0 3.500 3.500l2-2M13 10.500l2-2A2.500 2.500 0 0 0 11.500 5l-2 2', external: 'M8 5H4.500v10.500H15V12M11 4h5v5M16 4l-7 7', filter: 'M3.500 6h13M6 10h8M8.500 14h3', back: 'M12 4.500 6.500 10l5.500 5.500', down: 'M4.500 7.500 10 13l5.500-5.500', up: 'M4.500 12.500 10 7l5.500 5.500',
  volume: 'M4 8v4h2.500L10 15V5L6.500 8zM13 7.500a3.500 3.500 0 0 1 0 5M15 5.500a6.500 6.500 0 0 1 0 9', flag: 'M5 17V3.500M5 4h9l-2 3 2 3H5', download: 'M10 3.500v9M6 9l4 4 4-4M4 16.500h12', upload: 'M10 13V4M6 7.500l4-4 4 4M4 16.500h12', more: 'M5 10v.01M10 10v.01M15 10v.01',
};
export type IconName = keyof typeof P & string;
const SOLID = new Set(['play']);
export function Icon({ name, size = 20, ...r }: { name: IconName; size?: number } & SVGProps<SVGSVGElement>) {
  return <svg width={size} height={size} viewBox="0 0 20 20" fill={SOLID.has(name) ? 'currentColor' : 'none'} stroke="currentColor" strokeWidth={/^(drag|more)$/.test(name) ? 2.4 : 1.6} strokeLinecap="square" aria-hidden {...r}><path d={P[name]} /></svg>;
}
