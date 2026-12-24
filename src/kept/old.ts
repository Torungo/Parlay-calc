/** Crates from the first version: "Songs" and "Samples" with markers, tags and a status. All of it goes into the note, so nothing is lost. */
import { GENRES, type Kept, type MyCrate } from '@shared/types';
import { crate, keptRow } from './read';

type Any = Record<string, any>; // eslint-disable-line
const clock = (s: number): string => { const t = Math.floor(s), h = Math.floor(t / 3600), m = Math.floor((t % 3600) / 60), r = String(t % 60).padStart(2, '0'); return h ? `${h}:${String(m).padStart(2, '0')}:${r}` : `${m}:${r}`; };
const STATUS: Record<string, string> = { chopped: 'Chopped', used: 'Used' };

export function fromOldRows(playlists: unknown, entries: unknown): { crates: MyCrate[]; kept: Kept[] } {
  const crates: MyCrate[] = [], kept: Kept[] = [];
  for (const p of (Array.isArray(playlists) ? playlists : []) as Any[]) {
    if (!p || p.deletedAt) continue;
    try { crates.push(crate({ id: p.id, name: p.name, color: p.color, createdAt: p.createdAt })); } catch { /* not a crate */ }
  }
  const ids = new Set(crates.map((c) => c.id)), order = (Array.isArray(entries) ? entries : []) as Any[];
  for (const e of [...order].sort((a, b) => (a?.position ?? 0) - (b?.position ?? 0))) {
    if (!e || e.deletedAt || !ids.has(e.playlistId)) continue;
    const r = e.release ?? {}, note = [
      e.track ? [e.track.position, e.track.title].filter(Boolean).join(' ') : '',
      ...((e.markers ?? []) as Any[]).map((m) => `${clock(Number(m.seconds) || 0)} ${m.note ?? ''}`.trim()),
      e.tags?.length ? (e.tags as string[]).join(', ') : '', STATUS[e.status] ?? '', e.note ?? '',
    ].filter(Boolean).join('\n');
    try {
      kept.push(keptRow({
        id: e.id, crateId: e.playlistId, at: e.addedAt, note, bpm: e.bpm, key: e.musicalKey, oldCover: r.cover ?? r.thumb,
        rec: { id: r.id, artist: r.artist, title: r.title, year: r.year, country: r.countryId ?? '', place: null, genres: GENRES.reduce((n, g, i) => (r.genres?.includes(g.name) ? n | 1 << i : n), 0), label: r.label, catno: r.catno, kind: r.formats?.find((f: string) => /^(LP|EP|7"|10"|12"|Single)$/.test(f)) ?? null, video: e.video?.youtubeId ?? null, spare: null, crop: null, tones: null },
      }));
    } catch { /* a damaged row must not cost me the others */ }
  }
  return { crates, kept };
}
