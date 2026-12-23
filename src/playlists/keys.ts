/** 12 notes. Stored with sharps, shown with both names. `col` is the place on a piano, in half key widths. */
export const NOTES = [
  { note: 'C', flat: null, black: false, col: 1 }, { note: 'C#', flat: 'Db', black: true, col: 2 }, { note: 'D', flat: null, black: false, col: 3 }, { note: 'D#', flat: 'Eb', black: true, col: 4 },
  { note: 'E', flat: null, black: false, col: 5 }, { note: 'F', flat: null, black: false, col: 7 }, { note: 'F#', flat: 'Gb', black: true, col: 8 }, { note: 'G', flat: null, black: false, col: 9 },
  { note: 'G#', flat: 'Ab', black: true, col: 10 }, { note: 'A', flat: null, black: false, col: 11 }, { note: 'A#', flat: 'Bb', black: true, col: 12 }, { note: 'B', flat: null, black: false, col: 13 },
] as const;
export const ALL_KEYS: string[] = NOTES.flatMap((n) => [n.note, `${n.note}m`]);

export const splitKey = (k: string | null): { note: string | null; minor: boolean } => (k ? { note: k.replace(/m$/, ''), minor: k.endsWith('m') } : { note: null, minor: false });
export const joinKey = (note: string | null, minor: boolean): string | null => (note ? note + (minor ? 'm' : '') : null);
/** "A#m" -> "A# minor (Bb minor)" */
export const keyName = (k: string): string => {
  const { note, minor } = splitKey(k), mode = minor ? 'minor' : 'major', flat = NOTES.find((n) => n.note === note)?.flat;
  return `${note} ${mode}${flat ? ` (${flat} ${mode})` : ''}`;
};
