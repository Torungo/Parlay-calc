export const pct = (p: number, d = 0): string => {
  const v = p * 100;
  if (v > 0 && v < 0.1) return '<0.1%';
  if (v < 100 && v > 99.9) return '>99.9%';
  return `${v.toFixed(v < 1 || (v > 99 && v < 100) ? 1 : d)}%`;
};
export const money = (v: number): string => `${v < 0 ? '\u2212' : ''}$${Math.abs(v).toLocaleString('en-US', { minimumFractionDigits: 2, maximumFractionDigits: 2 })}`;
export const signed = (v: number, d = 1): string => `${v > 0 ? '+' : v < 0 ? '\u2212' : ''}${Math.abs(v).toFixed(d)}`;
export const time = (iso: string): string => new Date(iso).toLocaleTimeString([], { hour: 'numeric', minute: '2-digit' });
export const day = (iso: string): string => new Date(iso).toLocaleDateString([], { weekday: 'short', month: 'short', day: 'numeric' });
export function stamp(iso: string | null | undefined): string {
  if (!iso) return 'never';
  const d = new Date(iso);
  return d.toDateString() === new Date().toDateString() ? time(iso) : `${day(iso)}, ${time(iso)}`;
}
export const isoDay = (d: Date): string => `${d.getFullYear()}-${String(d.getMonth() + 1).padStart(2, '0')}-${String(d.getDate()).padStart(2, '0')}`;
