export const count = (n: number): string => n.toLocaleString('en-US');
export const decadeName = (d: number | null): string => (d == null ? 'Any decade' : `${d}s`);
export const clock = (s: number): string => { const t = Math.max(0, Math.floor(s)), h = Math.floor(t / 3600), m = Math.floor((t % 3600) / 60), r = String(t % 60).padStart(2, '0'); return h ? `${h}:${String(m).padStart(2, '0')}:${r}` : `${m}:${r}`; };
/** "1:42", "102", "1:02:03" -> seconds, or null. */
export const parseClock = (v: string): number | null => { const p = v.trim().split(':'); if (!p.length || p.length > 3 || p.some((x) => !/^\d+(\.\d+)?$/.test(x))) return null; return p.reduce((a, x) => a * 60 + Number(x), 0); };
export const youtubeSearch = (artist: string, title: string): string => `https://www.youtube.com/results?search_query=${encodeURIComponent(`${artist} ${title}`)}`;
/** Discogs files some records under a country called "Unknown". */
export const releasedIn = (country: string | null): string => (country && country !== 'Unknown' ? `Released in ${country}` : 'Release country unknown');
