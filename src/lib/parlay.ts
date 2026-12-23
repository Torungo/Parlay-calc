import { americanToDecimal, decimalToAmerican } from './odds';
import { jointHit, probOf, noPush, type Joint, type Market, type Selection, type Side } from './engine/joint';
import { Rng } from './rng';
import type { BookId, GameCard, League } from './types';

export type Leg = {
  key: string; gameId: string; league: League; start: string; matchup: string; label: string; team: string | null;
  sel: Selection; american: number; dec: number;
  /** Final (blended) chance this leg wins, pushes removed. */
  p: number; push: number; color: string; alt: string; badge: string;
};

export const legKey = (id: string, m: Market, s: Side): string => `${id}|${m}|${s}`;
export const fmtLine = (n: number): string => (n > 0 ? `+${n}` : n < 0 ? `\u2212${Math.abs(n)}` : 'PK');

export function legsOf(g: GameCard, book: BookId): Leg[] {
  const o = g.odds[book], p = g.priced[book];
  if (!o || !p) return [];
  const mk = (market: Market, side: Side, american: number, prob: number, push: number, line?: number): Leg => {
    const t = side === 'home' ? g.home : side === 'away' ? g.away : null;
    return {
      key: legKey(g.id, market, side), gameId: g.id, league: g.league, start: g.start, matchup: `${g.away.abbr} @ ${g.home.abbr}`,
      label: market === 'ml' ? `${t!.short} to win` : market === 'spread' ? `${t!.short} ${fmtLine(line!)}` : `${side === 'over' ? 'Over' : 'Under'} ${line}`,
      team: t?.abbr ?? null, sel: line == null ? { market, side } : { market, side, line }, american, dec: americanToDecimal(american), p: prob, push,
      color: (t ?? g.home).color, alt: (t ?? g.away).alt, badge: t?.abbr ?? (side === 'over' ? 'OVR' : 'UND'),
    };
  };
  const out: Leg[] = [];
  if (o.ml) out.push(mk('ml', 'home', o.ml.home, p.ml.final, p.ml.push), mk('ml', 'away', o.ml.away, 1 - p.ml.final, p.ml.push));
  if (o.spread && p.spread) out.push(mk('spread', 'home', o.spread.home, p.spread.final, p.spread.push, o.spread.line), mk('spread', 'away', o.spread.away, 1 - p.spread.final, p.spread.push, 0 - o.spread.line));
  if (o.total && p.total) out.push(mk('total', 'over', o.total.over, p.total.final, p.total.push, o.total.line), mk('total', 'under', o.total.under, 1 - p.total.final, p.total.push, o.total.line));
  return out;
}

export type ParlayMath = {
  legs: Leg[]; dec: number; american: number; p: number; breakEven: number; evPer100: number;
  /** True when same-game legs make the payout an estimate. */
  estimate: boolean;
};
export type JointMap = Map<string, Joint>;

/** Two legs that repeat, contradict or fully contain one another. */
export function conflict(a: Leg, b: Leg, j?: Joint): 'duplicate' | 'contradiction' | 'redundant' | null {
  if (a.gameId !== b.gameId) return null;
  if (a.key === b.key) return 'duplicate';
  if (a.sel.market === b.sel.market) return 'contradiction';
  if (j) {
    const both = jointHit(j, [a.sel, b.sel]);
    if (both < 1e-4) return 'contradiction';
    const pa = noPush(probOf(j, a.sel)), pb = noPush(probOf(j, b.sel));
    if (both > 0.985 * Math.min(pa, pb)) return 'redundant';
  }
  return null;
}

/** Combined odds and hit chance. Different games multiply; same-game legs are counted in that game's saved simulations. */
export function parlayMath(legs: Leg[], joints: JointMap = new Map()): ParlayMath {
  const by = new Map<string, Leg[]>();
  for (const l of legs) { const a = by.get(l.gameId); if (a) a.push(l); else by.set(l.gameId, [l]); }
  let dec = 1, p = 1, estimate = false;
  for (const [id, ls] of by) {
    const d = ls.reduce((s, l) => s * l.dec, 1), ind = ls.reduce((s, l) => s * l.p, 1);
    if (ls.length === 1) { dec *= d; p *= ls[0].p; continue; }
    estimate = true;
    const j = joints.get(id);
    if (!j) throw new Error('Same-game legs need that game\u2019s saved simulations');
    const both = jointHit(j, ls.map((l) => l.sel));
    p *= both;
    // Sportsbooks shorten the price when legs help each other; they rarely lengthen it when legs clash.
    dec *= Math.max(1.01, both > ind && both > 0 ? (d * ind) / both : d);
  }
  return { legs, dec, american: dec > 1.0001 ? decimalToAmerican(dec) : 0, p, breakEven: 1 / dec, evPer100: 100 * (p * dec - 1), estimate };
}

export type BuildInput = {
  pool: Leg[]; legs: number; target: number; minHit: number; markets: Market[]; leagues: League[];
  from?: number; to?: number; now: number; exclude: string[]; locked: Leg[]; sameGame: boolean; joints?: JointMap; seed: number; want?: number;
};
export type Label = 'Safest' | 'Best value' | 'Balanced' | 'Long shot';
export type Option = ParlayMath & { label: Label; id: string };
export type BuildResult =
  | { ok: true; options: Option[]; note: string | null }
  | { ok: false; reason: string; closest: ParlayMath | null; maxLegs: number };

export const TOL = 0.15;
const inWindow = (dec: number, t: number) => dec >= t * (1 - TOL) - 1e-9 && dec <= t * (1 + TOL) + 1e-9;
const idOf = (ls: Leg[]) => ls.map((l) => l.key).sort().join('+');
const shared = (a: Leg[], b: Set<string>) => a.reduce((s, l) => s + (b.has(l.key) ? 1 : 0), 0);

export function eligible(b: BuildInput): Leg[] {
  const lockedKeys = new Set(b.locked.map((l) => l.key)), lockedGames = new Set(b.locked.map((l) => l.gameId));
  return b.pool.filter((l) => {
    if (lockedKeys.has(l.key)) return false;
    if (Date.parse(l.start) <= b.now) return false;
    if (!b.markets.includes(l.sel.market) || !b.leagues.includes(l.league)) return false;
    if (b.from != null && Date.parse(l.start) < b.from) return false;
    if (b.to != null && Date.parse(l.start) > b.to) return false;
    if (l.p < b.minHit) return false;
    if (b.exclude.some((t) => t === `${l.league}:${l.team}` || (l.team == null && l.matchup.split(' @ ').some((x) => t === `${l.league}:${x}`)))) return false;
    if (!b.sameGame && lockedGames.has(l.gameId)) return false;
    return true;
  });
}

export function buildParlays(b: BuildInput): BuildResult {
  const locked = b.locked.filter((l) => Date.parse(l.start) > b.now);
  const N = b.legs, joints = b.joints ?? new Map();
  const pool = eligible(b);
  const games = [...new Set(pool.map((l) => l.gameId))];
  const need = N - locked.length;
  const perGame = b.sameGame ? 3 : 1;
  const lockedCount = new Map<string, number>();
  for (const l of locked) lockedCount.set(l.gameId, (lockedCount.get(l.gameId) ?? 0) + 1);
  const capacity = games.reduce((s, g) => {
    const mk = new Set(pool.filter((l) => l.gameId === g).map((l) => l.sel.market));
    return s + Math.max(0, Math.min(perGame - (lockedCount.get(g) ?? 0), mk.size));
  }, 0);
  if (need < 0) return { ok: false, reason: `You included ${locked.length} picks but asked for ${N} legs.`, closest: null, maxLegs: locked.length + capacity };
  if (capacity < need) {
    return { ok: false, reason: capacity + locked.length < 2 ? 'No upcoming games match these filters.' : `Only ${capacity + locked.length} legs are available with these filters.`, closest: null, maxLegs: capacity + locked.length };
  }

  const cache = new Map<string, boolean>();
  const clash = (x: Leg, y: Leg): boolean => {
    if (x.gameId !== y.gameId) return false;
    if (!b.sameGame) return true;
    const k = x.key < y.key ? x.key + y.key : y.key + x.key;
    let v = cache.get(k);
    if (v == null) cache.set(k, (v = conflict(x, y, joints.get(x.gameId)) != null));
    return v;
  };
  for (let i = 0; i < locked.length; i++) for (let j = 0; j < i; j++) if (clash(locked[i], locked[j])) return { ok: false, reason: 'Two included picks clash with each other.', closest: null, maxLegs: capacity + locked.length };

  const math = (ls: Leg[]) => parlayMath(ls, joints);
  const T = Math.log(b.target);
  const found = new Map<string, ParlayMath>();
  let near: ParlayMath | null = null;
  const consider = (ls: Leg[]) => {
    const m = math(ls.slice()); // copy: the search keeps editing its own list
    if (inWindow(m.dec, b.target)) { if (found.size < 60000) found.set(idOf(ls), m); }
    if (!near || Math.abs(Math.log(m.dec) - T) < Math.abs(Math.log(near.dec) - T)) near = m;
    return m;
  };

  let combos = 1;
  for (let i = 0; i < need; i++) combos *= (pool.length - i) / (i + 1);
  const exact = combos <= 120000;
  if (exact) {
    const cur: Leg[] = [...locked];
    const rec = (i: number, left: number) => {
      if (!left) { consider(cur); return; }
      for (let k = i; k <= pool.length - left; k++) {
        const l = pool[k];
        if (cur.some((c) => clash(c, l))) continue;
        cur.push(l); rec(k + 1, left - 1); cur.pop();
      }
    };
    rec(0, need);
  } else search();

  /** Random restarts plus one-leg swaps: first reach the payout window, then climb on a chosen score. */
  function search() {
    const R = new Rng(b.seed);
    const goals: ((m: ParlayMath) => number)[] = [(m) => m.evPer100 / 100, (m) => m.p * b.target, (m) => Math.log(m.dec) - T + 0.3 * (m.p * m.dec), () => 0];
    const deadline = Date.now() + 1400;
    for (let run = 0; run < 900 && Date.now() < deadline; run++) {
      const goal = goals[run % goals.length];
      const cur: Leg[] = [...locked];
      let guard = 0;
      while (cur.length < N && guard++ < 4000) {
        const l = pool[(R.next() * pool.length) | 0];
        if (!cur.some((c) => clash(c, l))) cur.push(l);
      }
      if (cur.length < N) continue;
      const jitter = new Map<string, number>();
      const val = (m: ParlayMath, ls: Leg[]) => {
        const off = Math.abs(Math.log(m.dec) - T), pen = off <= Math.log(1 + TOL) - 0.001 ? 0 : off * 40;
        let j = 0;
        for (const l of ls) { let v = jitter.get(l.key); if (v == null) jitter.set(l.key, (v = R.next() * 0.05)); j += v; }
        return goal(m) + j - pen;
      };
      let best = val(consider(cur), cur);
      for (let step = 0, stale = 0; step < 260 && stale < 90; step++) {
        const i = locked.length + ((R.next() * need) | 0);
        const l = pool[(R.next() * pool.length) | 0], old = cur[i];
        if (cur.some((c, k) => k !== i && (c.key === l.key || clash(c, l))) || l.key === old.key) { stale++; continue; }
        cur[i] = l;
        const v = val(consider(cur), cur);
        if (v > best) { best = v; stale = 0; } else { cur[i] = old; stale++; }
      }
    }
  }

  const all = [...found.values()];
  if (!all.length) {
    const c = near as ParlayMath | null;
    return { ok: false, reason: c ? `No ${N}-leg parlay lands within 15% of ${b.target}x.` : `No valid ${N}-leg combination exists with these filters.`, closest: c, maxLegs: capacity + locked.length };
  }

  // Pick a varied set: each new option may share at most half its legs with every option already chosen.
  const max = Math.floor(N / 2);
  const rnd = new Rng(b.seed ^ 0x5bd1e995);
  const noise = new Map(all.map((m) => [m, 1 + 0.03 * rnd.next()]));
  const byP = [...all].sort((x, y) => y.p * noise.get(y)! - x.p * noise.get(x)!);
  const byEv = [...all].sort((x, y) => y.evPer100 + 100 * noise.get(y)! - x.evPer100 - 100 * noise.get(x)!);
  const byDec = [...all].sort((x, y) => y.dec * noise.get(y)! - x.dec * noise.get(x)!);
  const rank = new Map<ParlayMath, number>();
  byP.forEach((m, i) => rank.set(m, i));
  byEv.forEach((m, i) => rank.set(m, rank.get(m)! + i));
  const byMid = [...all].sort((x, y) => rank.get(x)! - rank.get(y)!);
  const want = b.want ?? 8;
  const chosen: ParlayMath[] = [], sets: Set<string>[] = [];
  const lists = [byP, byEv, byMid, byDec], at = [0, 0, 0, 0];
  for (let turn = 0, dry = 0; chosen.length < want && dry < 4; turn++) {
    const k = turn % 4, L = lists[k];
    let hit = false;
    while (at[k] < L.length) {
      const m = L[at[k]++];
      if (sets.every((s) => shared(m.legs, s) <= max)) { chosen.push(m); sets.push(new Set(m.legs.map((l) => l.key))); hit = true; break; }
    }
    dry = hit ? 0 : dry + 1;
  }
  const note = chosen.length >= 6 ? null
    : `Only ${chosen.length} different ${chosen.length === 1 ? 'option fits' : 'options fit'}. ${locked.length > max ? 'Included picks take up more than half of every parlay, so varied options are limited.' : 'More games, bet types or a lower minimum hit % would open up more.'}`;
  return { ok: true, options: labelOptions(chosen), note };
}

/** Labels come from the options' own numbers: highest hit chance, highest expected value, biggest payout, or in between. */
export function labelOptions(ms: ParlayMath[]): Option[] {
  const z = (f: (m: ParlayMath) => number) => {
    const v = ms.map(f), a = v.reduce((s, x) => s + x, 0) / v.length, d = Math.sqrt(v.reduce((s, x) => s + (x - a) ** 2, 0) / v.length) || 1;
    return v.map((x) => (x - a) / d);
  };
  const zp = z((m) => m.p), ze = z((m) => m.evPer100), zd = z((m) => m.dec);
  const top = (v: number[], skip: number[]) => v.map((x, i) => [x, i]).filter(([, i]) => !skip.includes(i)).sort((x, y) => y[0] - x[0])[0]?.[1];
  const lab = new Map<number, Label>();
  const s = top(zp, []); if (s != null) lab.set(s, 'Safest');
  const e = top(ze, [...lab.keys()]); if (e != null) lab.set(e, 'Best value');
  const d = top(zd, [...lab.keys()]); if (d != null) lab.set(d, 'Long shot');
  const order: Label[] = ['Safest', 'Best value', 'Balanced', 'Long shot'];
  return ms.map((m, i) => {
    let label = lab.get(i);
    if (!label) label = Math.max(zp[i], ze[i], zd[i]) < 0.6 ? 'Balanced' : zp[i] >= ze[i] && zp[i] >= zd[i] ? 'Safest' : ze[i] >= zd[i] ? 'Best value' : 'Long shot';
    return { ...m, label, id: idOf(m.legs) };
  }).sort((x, y) => order.indexOf(x.label) - order.indexOf(y.label) || y.p - x.p);
}

/** Replace one leg with the pick that keeps the payout closest to the target. */
export function swapLeg(cur: Leg[], index: number, b: BuildInput, avoid: Set<string>): ParlayMath | null {
  const rest = cur.filter((_, i) => i !== index), joints = b.joints ?? new Map();
  const opts = eligible({ ...b, locked: [] }).filter((l) => !avoid.has(l.key) && l.key !== cur[index].key && !rest.some((r) => r.gameId === l.gameId && (!b.sameGame || conflict(r, l, joints.get(l.gameId)) != null)));
  const scored = opts.map((l) => parlayMath([...rest.slice(0, index), l, ...rest.slice(index)], joints))
    .map((m) => ({ m, off: Math.abs(Math.log(m.dec / b.target)) }))
    .sort((x, y) => (x.off <= 0.14 && y.off <= 0.14 ? y.m.evPer100 - x.m.evPer100 : x.off - y.off));
  return scored[0]?.m ?? null;
}
