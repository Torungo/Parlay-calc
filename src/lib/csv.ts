/** Minimal CSV reader (quotes supported). Returns only the requested columns to keep memory low. */
export function parseCsv<K extends string>(text: string, cols: readonly K[]): Record<K, string>[] {
  const out: Record<K, string>[] = [];
  let i = 0;
  const L = text.length;
  const row = (): string[] | null => {
    if (i >= L) return null;
    const r: string[] = [];
    for (;;) {
      let v = '';
      if (text[i] === '"') {
        i++;
        for (;;) {
          const e = text.indexOf('"', i);
          if (e < 0) { v += text.slice(i); i = L; break; }
          v += text.slice(i, e);
          i = e + 1;
          if (text[i] === '"') { v += '"'; i++; } else break;
        }
      } else {
        const s = i;
        while (i < L && text[i] !== ',' && text[i] !== '\n' && text[i] !== '\r') i++;
        v = text.slice(s, i);
      }
      r.push(v);
      if (text[i] === ',') { i++; continue; }
      if (text[i] === '\r') i++;
      if (text[i] === '\n') i++;
      return r;
    }
  };
  const head = row() ?? [];
  const idx = cols.map((c) => {
    const k = head.indexOf(c);
    if (k < 0) throw new Error(`CSV column missing: ${c}`);
    return k;
  });
  for (let r = row(); r; r = row()) {
    if (r.length < 2) continue;
    const o = {} as Record<K, string>;
    cols.forEach((c, k) => (o[c] = r![idx[k]] ?? ''));
    out.push(o);
  }
  return out;
}
/** Empty or non-numeric becomes null, never 0. */
export const num = (s: string | undefined): number | null => {
  if (s == null || s === '' || s === 'NA') return null;
  const v = Number(s);
  return Number.isFinite(v) ? v : null;
};
