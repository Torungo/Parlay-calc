/** Tap tempo. Pure, so it can be tested with exact times. */
export const TAP_RESET = 2000; // a pause this long starts over
const BOUNCE = 100; // two taps closer than this are one tap
const KEEP = 32;
export const BPM_MIN = 20, BPM_MAX = 400;

/** `t` in milliseconds. Returns the taps to keep, starting over after a pause. */
export const addTap = (taps: number[], t: number): number[] => {
  const last = taps.at(-1);
  if (last === undefined || t - last > TAP_RESET || t < last) return [t];
  return t - last < BOUNCE ? taps : [...taps, t].slice(-KEEP);
};
const median = (v: number[]): number => { const s = [...v].sort((a, b) => a - b), m = s.length >> 1; return s.length % 2 ? s[m] : (s[m - 1] + s[m]) / 2; };

/**
 * Places every tap on a beat number, so a beat I missed counts as two and a stray extra tap is dropped.
 * The tempo is the median slope between all pairs of taps: one sloppy tap hardly moves it, unlike an average.
 */
export const tempo = (taps: number[]): number | null => {
  if (taps.length < 2) return null;
  const beat = median(taps.slice(1).map((t, i) => t - taps[i]));
  const at: { n: number; t: number }[] = [{ n: 0, t: taps[0] }];
  for (const t of taps.slice(1)) {
    const last = at[at.length - 1], gap = (t - last.t) / beat;
    if (gap >= 0.6) at.push({ n: last.n + Math.max(1, Math.round(gap)), t });
  }
  if (at.length < 2) return null;
  const slopes: number[] = [];
  for (let i = 0; i < at.length; i++) for (let j = i + 1; j < at.length; j++) slopes.push((at[j].t - at[i].t) / (at[j].n - at[i].n));
  const bpm = 60_000 / median(slopes);
  // Under 8 taps the decimals are only noise.
  return at.length >= 8 ? Math.round(bpm * 10) / 10 : Math.round(bpm);
};
export const inRange = (bpm: number): boolean => bpm >= BPM_MIN && bpm <= BPM_MAX;
/** "92", "92.5", "92,5" -> number. null when it is not a tempo. */
export const parseBpm = (v: string): number | null => {
  const s = v.trim().replace(',', '.');
  if (!/^\d+(\.\d+)?$/.test(s)) return null;
  const n = Math.round(Number(s) * 100) / 100;
  return inRange(n) ? n : null;
};
