import type { Entry, EntryQuery, PlaylistType } from '../../shared/types';

const PLAIN: Record<string, string> = { ß: 'ss', ø: 'o', ł: 'l', đ: 'd', ð: 'd', þ: 'th', æ: 'ae', œ: 'oe', ı: 'i', ŋ: 'n', ħ: 'h', '’': "'", '‘': "'" };
/** Lower case without accents, so "salon" finds "Salón" and "sigur" finds "SIGUR". */
export const fold = (s: string): string => s.normalize('NFKD').replace(/[\u0300-\u036f]/g, '').toLowerCase().replace(/[ßøłđðþæœıŋħ’‘]/g, (c) => PLAIN[c]).normalize('NFC');

/** Every word must appear somewhere in the entry. Status, tag, key and BPM only exist in Samples crates. */
export const matches = (e: Entry, type: PlaylistType, q: EntryQuery): boolean => {
  if (q.playlistId && e.playlistId !== q.playlistId) return false;
  if (q.type && type !== q.type) return false;
  if ((q.status || q.tag || q.key || q.bpmMin !== undefined || q.bpmMax !== undefined) && type !== 'samples') return false;
  if (q.status && e.status !== q.status) return false;
  if (q.tag && !e.tags.includes(q.tag)) return false;
  if (q.key && e.musicalKey !== q.key) return false;
  if (q.bpmMin !== undefined && (e.bpm === null || e.bpm < q.bpmMin)) return false;
  if (q.bpmMax !== undefined && (e.bpm === null || e.bpm > q.bpmMax)) return false;
  const words = fold(q.q ?? '').split(/\s+/).filter(Boolean);
  if (!words.length) return true;
  const hay = fold([e.release.artist, e.release.title, e.track?.title, e.release.label, e.release.country, e.note, ...e.markers.map((m) => m.note)].filter(Boolean).join('\n'));
  return words.every((w) => hay.includes(w));
};
