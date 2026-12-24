import { clamp } from '../core/math';

/** How long a throw runs on, in seconds. */
const GLIDE = 0.3;
/** Faster than this (sleeves per second) nobody sees single sleeves any more, and they would fall all at once. */
const FASTEST = 80;
/** Further than this, a run leaves out the middle. */
const FAR = 90;
/** Past the ends it gives a little, and less the further I pull. */
export const stiff = (x: number, last: number): number => (x < 0 ? -0.34 * (1 - Math.exp(x * 0.9)) : x > last ? last + 0.34 * (1 - Math.exp((last - x) * 0.9)) : x);

/**
 * Moves through the crate. `at` says where I am: 3.4 means that sleeve 3 is tipped over by 40 %.
 * Keys and clicks name a sleeve, the wheel and the hand push it along. Whatever it is doing, a new wish starts from there.
 */
export class Riffle {
  at = 0;
  /** The number of the last sleeve. */
  last = 0;
  /** Set in the moment in which a run leaves out the middle. */
  skipped = false;
  private v = 0; private goal = 0; private raw = 0; private idle = 0; private ran = 0;
  private how: 'rest' | 'run' | 'hand' | 'pad' | 'glide' = 'rest';

  /** Something is holding it: the sleeves follow at once instead of falling by their own weight. */
  get held(): boolean { return this.how === 'hand' || this.how === 'pad'; }
  /** It was pushed last, so it decides which sleeve is at the front, also when it has come to rest. Otherwise somebody told it. */
  leads = false;
  get front(): number { return clamp(Math.round(this.at), 0, this.last); }

  /** To a sleeve. The next one at once; far ones in a quick run, so I see the ones between go by. */
  to(i: number): void { this.leads = false; this.goal = clamp(i, 0, this.last); if (this.how !== 'run') { this.how = 'run'; this.ran = 0; this.v = Math.abs(this.v); } }
  /** There already, without moving. */
  jump(i: number): void { this.leads = false; this.goal = clamp(i, 0, this.last); this.rest(); }
  private rest(): void { this.at = this.goal; this.v = 0; this.how = 'rest'; }
  /** By hand, or two fingers on a trackpad, which never says that it lets go. In sleeves. */
  push(by: number, how: 'hand' | 'pad' = 'hand'): void {
    if (!this.held) this.raw = this.at; this.leads = true;
    this.how = how; this.raw = clamp(this.raw + by, -4, this.last + 4); this.at = stiff(this.raw, this.last); this.idle = 0;
  }
  /** Lets go, at `v` sleeves per second. It comes to rest on a sleeve, never between two. A real throw moves on by at least one. */
  release(v: number): void {
    if (!this.held) return;
    this.v = clamp(v, -FASTEST, FASTEST);
    let goal = Math.round(this.at + this.v * GLIDE);
    if (this.v > 2.5) goal = Math.max(goal, Math.floor(this.at) + 1); else if (this.v < -2.5) goal = Math.min(goal, Math.ceil(this.at) - 1);
    this.goal = clamp(goal, 0, this.last); this.how = 'glide';
  }
  /** Returns true while it moves. */
  step(dt: number): boolean {
    this.skipped = false; if (this.how === 'rest') return false;
    if (this.how === 'hand') return true;
    if (this.how === 'pad') { if ((this.idle += dt) > 0.09) this.release(0); return true; }
    const off = this.goal - this.at;
    if (this.how === 'run') {
      if (Math.abs(off) <= 1) { this.rest(); return true; }
      const far = Math.abs(off), way = Math.sign(off); this.v = Math.min(this.v + 420 * dt, clamp(far * 7, 30, FASTEST)); const by = Math.min(far, Math.max(this.ran ? 0 : 1, this.v * dt)); // the first one goes at once
      this.at += way * by; this.ran += by; if (far > FAR && this.ran > 9) { this.at = this.goal - way * 44; this.skipped = true; } return true;
    }
    // Friction. This is the exact course of a body that slows down by itself, bent a little so that it ends on a whole number.
    const w = 1 / GLIDE, x = -off, k = Math.exp(-w * dt), q = this.v + w * x;
    this.at = stiff(this.goal + (x + q * dt) * k, this.last); this.v = (this.v - w * q * dt) * k;
    if (Math.abs(this.goal - this.at) < 0.6 && Math.abs(this.v) < 5) this.rest(); // the last bit is the sleeve's own weight
    return true;
  }
}

/**
 * How far one turn of the wheel goes. A mouse wheel clicks: one click, one sleeve, however many pixels the browser makes of it.
 * A trackpad sends a stream of small numbers, no two the same: that is a distance.
 */
export class Wheel {
  private notch = 0; private since = 1; private pad = false;
  /** Time goes by between two events. */
  step(dt: number): void { this.since += dt; }
  /** Whole sleeves for a wheel that clicks, otherwise a part of one. */
  read(d: number): { clicks: number; part: number } {
    const n = Math.abs(d), fresh = this.since > 0.14; this.since = 0;
    if (fresh) { this.notch = n; this.pad = n < 40; } else if (n < 40) this.pad = true;
    if (!this.pad) {
      if (n < this.notch * 0.9) this.notch = n;
      const clicks = Math.round(n / this.notch);
      if (Math.abs(n / this.notch - clicks) < 0.02) return { clicks: Math.sign(d) * clicks, part: 0 };
      this.pad = true;
    }
    return { clicks: 0, part: d / 90 };
  }
}
