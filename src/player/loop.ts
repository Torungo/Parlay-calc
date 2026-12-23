/**
 * Loop timing, kept pure so it can be tested.
 *
 * How tight can a YouTube loop be? The player lives in another origin's iframe, so the page only sees
 * messages. The reported time is refreshed a few times per second, so between refreshes PlayClock carries it
 * forward with the real clock. Near the end of a loop it is checked every 16 ms, and the jump is sent
 * LEAD seconds early to cover the message delay. After that YouTube needs a moment to seek, usually short
 * when the part is already buffered. So expect the end point to be right within a few hundredths of a second and
 * a small audible gap at the jump. It is good for finding a chop, not for sample-accurate looping.
 */
export type Loop = { from: number; to: number };
export const LEAD = 0.03;
const MIN_LENGTH = 0.1;
const SLACK = 0.75; // how far one step may exceed real time before it counts as a jump

export const validLoop = (l: Loop | null): l is Loop => !!l && Number.isFinite(l.from) && Number.isFinite(l.to) && l.to - l.from >= MIN_LENGTH;

/** Estimates the playhead between YouTube's own updates. */
export class PlayClock {
  private raw = -1;
  private seenAt = 0;
  reset(): void { this.raw = -1; }
  /** @param raw what getCurrentTime() says, @param now milliseconds */
  read(raw: number, now: number, playing: boolean, rate = 1): number {
    if (raw !== this.raw || !playing) { this.raw = raw; this.seenAt = now; return raw; }
    return raw + Math.min(1, ((now - this.seenAt) / 1000) * rate); // never run away if YouTube goes quiet
  }
}

/**
 * Should playback jump back now? Only when the playhead ran over the end by itself.
 * If I click further along on purpose, playback carries on from there and the loop waits.
 */
export function crossedEnd(prev: number, time: number, elapsed: number, loop: Loop): boolean {
  const edge = loop.to - LEAD;
  if (time < edge) return false;
  const ran = time - prev;
  return prev < loop.to && ran >= 0 && ran <= elapsed + SLACK;
}

/** Milliseconds until the next look at the playhead: relaxed far from the end, every frame close to it. */
export function nextCheck(time: number, loop: Loop | null, rate = 1): number {
  if (!validLoop(loop) || time >= loop.to) return 250;
  const left = ((loop.to - LEAD - time) / rate) * 1000;
  return left > 500 ? Math.min(250, left - 400) : 16;
}
