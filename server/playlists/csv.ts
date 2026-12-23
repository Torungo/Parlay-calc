import type { Entry, Playlist } from '../../shared/types';

/** Excel and Sheets run a cell that starts with one of these as a formula. An apostrophe in front keeps it text. */
const FORMULA = /^[=+\-@\t\r\n＝＋－＠]/;
export const cell = (v: string | number | null | undefined): string => {
  if (v === null || v === undefined) return '';
  if (typeof v === 'number') return String(v);
  const s = FORMULA.test(v) ? `'${v}` : v;
  return /[",;\r\n]/.test(s) || s !== s.trim() ? `"${s.replaceAll('"', '""')}"` : s;
};
const clock = (s: number): string => { const t = Math.floor(s), h = Math.floor(t / 3600), m = Math.floor((t % 3600) / 60), r = String(t % 60).padStart(2, '0'); return h ? `${h}:${String(m).padStart(2, '0')}:${r}` : `${m}:${r}`; };
export const markerText = (e: Pick<Entry, 'markers'>): string => e.markers.map((m) => `${clock(m.seconds)} ${m.note.replace(/\s+/g, ' ')}`.trim()).join('; ');

const STATUS: Record<Entry['status'], string> = { 'to-chop': 'to chop', chopped: 'chopped', used: 'used' };
const HEAD = ['Crate', 'Type', 'No.', 'Artist', 'Title', 'Track position', 'Track', 'Duration', 'Year', 'Country (released)', 'Genres', 'Styles', 'Format', 'Label', 'Catalog no.', 'People who have it', 'People who want it', 'BPM', 'Key', 'Tags', 'Status', 'Markers', 'Note', 'Added', 'Discogs', 'YouTube'];

/** UTF-8 with BOM and CRLF, so Excel on Windows shows accents. One row per entry. */
export const toCsv = (playlists: Playlist[], entries: Entry[]): string => {
  const rows = playlists.flatMap((p) => entries.filter((e) => e.playlistId === p.id).map((e, i) => {
    const r = e.release, s = p.type === 'samples';
    return [
      p.name, p.type === 'samples' ? 'Samples' : 'Songs', i + 1, r.artist, r.title, e.track?.position, e.track?.title, e.track?.duration, r.year, r.country, r.genres.join(', '), r.styles.join(', '), r.formats.join(', '), r.label, r.catno,
      r.rarity.have, r.rarity.want, s ? e.bpm : null, s ? e.musicalKey : null, s ? e.tags.join(', ') : null, s ? STATUS[e.status] : null, markerText(e), e.note, e.addedAt.slice(0, 10),
      `https://www.discogs.com/release/${r.id}`, e.video ? `https://www.youtube.com/watch?v=${e.video.youtubeId}` : null,
    ];
  }));
  return `\ufeff${[HEAD, ...rows].map((r) => r.map(cell).join(',')).join('\r\n')}\r\n`;
};
