'use client';
import { createContext, useCallback, useContext, useEffect, useMemo, useRef, useState, type ReactNode } from 'react';
import { espnDay, fetchDay } from '@/lib/adapters/espn';
import { blendedJoint, priceGame } from '@/lib/pipeline';
import { conflict, legsOf, parlayMath, type JointMap, type Leg, type ParlayMath } from '@/lib/parlay';
import type { Joint, Summary } from '@/lib/engine/joint';
import type { BookId, Game, GameCard, GameSim, Index, LedgerEntry } from '@/lib/types';
import { liveSeed, liveState } from '@/lib/client/live';
import type { SimDone, SimJob } from '@/lib/client/sim.worker';

export const BASE = process.env.NEXT_PUBLIC_BASE ?? '';
export type LiveSim = { key: string; summary: Summary; joint: Joint };
export type SavedParlay = { id: string; savedAt: string; stake: number; dec: number; p: number; estimate: boolean; legs: Leg[]; book: BookId };
type Results = { updatedAt: string; entries: LedgerEntry[] };

type Ctx = {
  index: Index | null; games: GameCard[]; error: string | null; reload: () => void;
  results: Results | null; resultsError: string | null; loadResults: () => void;
  live: Record<string, LiveSim>; liveAt: string | null; liveError: string | null;
  book: BookId; setBook: (b: BookId) => void;
  now: number;
  slip: Leg[]; toggle: (l: Leg) => void; setSlip: (l: Leg[]) => void; has: (key: string) => boolean;
  sameGame: boolean; setSameGame: (v: boolean) => void;
  joints: JointMap; needJoints: (ids: string[]) => Promise<JointMap>;
  math: ParlayMath | null; mathError: string | null;
  notice: string | null; setNotice: (s: string | null) => void;
  stake: number; setStake: (n: number) => void;
  saved: SavedParlay[]; save: (m: ParlayMath, stake: number) => void; removeSaved: (id: string) => void;
  drawer: boolean; setDrawer: (v: boolean) => void;
  runLive: (job: SimJob) => Promise<SimDone>;
};
const C = createContext<Ctx | null>(null);
export const useApp = (): Ctx => {
  const c = useContext(C);
  if (!c) throw new Error('Provider missing');
  return c;
};

const read = <T,>(k: string, d: T): T => { try { const v = localStorage.getItem(k); return v ? (JSON.parse(v) as T) : d; } catch { return d; } };
const write = (k: string, v: unknown) => { try { localStorage.setItem(k, JSON.stringify(v)); } catch { /* private mode: keep it in memory only */ } };

async function getData<T>(path: string): Promise<T> {
  const r = await fetch(`${BASE}/data/${path}?t=${Math.floor(Date.now() / 30000)}`, { signal: AbortSignal.timeout(20000) });
  if (!r.ok) throw new Error(r.status === 404 ? 'not published yet' : `HTTP ${r.status}`);
  return (await r.json()) as T;
}
export const loadGame = (id: string): Promise<GameSim> => getData<GameSim>(`games/${id}.json`);

/** Live fields from ESPN laid over the saved card. Odds and pregame numbers stay as saved. */
const overlay = (c: GameCard, g: Game): GameCard => ({
  ...c, start: g.start, status: g.status, detail: g.detail, period: g.period, clock: g.clock, clockSecs: g.clockSecs, homeScore: g.homeScore, awayScore: g.awayScore,
  possession: g.possession, yardsToEndzone: g.yardsToEndzone, down: g.down, situation: g.situation,
});

export function Provider({ children }: { children: ReactNode }) {
  const [index, setIndex] = useState<Index | null>(null);
  const [error, setError] = useState<string | null>(null);
  const [results, setResults] = useState<Results | null>(null);
  const [resultsError, setResultsError] = useState<string | null>(null);
  const [scores, setScores] = useState<Map<string, Game>>(new Map());
  const [live, setLive] = useState<Record<string, LiveSim>>({});
  const [liveAt, setLiveAt] = useState<string | null>(null);
  const [liveError, setLiveError] = useState<string | null>(null);
  const [book, setBookRaw] = useState<BookId>('draftkings');
  const [now, setNow] = useState(() => Date.now());
  const [slip, setSlipRaw] = useState<Leg[]>([]);
  const [sameGame, setSameGameRaw] = useState(false);
  const [raw, setRaw] = useState<Map<string, Joint>>(new Map());
  const [notice, setNotice] = useState<string | null>(null);
  const [stake, setStakeRaw] = useState(10);
  const [saved, setSaved] = useState<SavedParlay[]>([]);
  const [drawer, setDrawer] = useState(false);
  const [ready, setReady] = useState(false);

  const load = useCallback(() => {
    getData<Index>('index.json').then((d) => { setIndex(d); setError(null); }).catch((e) => setError((e as Error).message));
  }, []);
  const loadResults = useCallback(() => {
    getData<Results>('results.json').then((d) => { setResults(d); setResultsError(null); }).catch((e) => setResultsError((e as Error).message));
  }, []);

  useEffect(() => {
    setBookRaw(read('book', 'draftkings')); setSlipRaw(read('slip', [])); setSameGameRaw(read('sameGame', false)); setStakeRaw(read('stake', 10)); setSaved(read('saved', []));
    setReady(true);
    load();
    const a = setInterval(() => { if (!document.hidden) load(); }, 5 * 60000);
    const b = setInterval(() => setNow(Date.now()), 15000);
    return () => { clearInterval(a); clearInterval(b); };
  }, [load]);

  // ---- Live scores: every 30 seconds while something is on (or about to start) and the page is visible ----
  const saved0 = index?.games;
  const pollable = useMemo(() => (saved0 ?? []).filter((g) => {
    const s = scores.get(g.id)?.status ?? g.status, t = Date.parse(g.start);
    return s === 'live' || (s === 'pre' && t - now < 10 * 60000 && now - t < 6 * 36e5);
  }), [saved0, scores, now]);
  const pollKey = [...new Set(pollable.map((g) => `${g.league}:${espnDay(0, Date.parse(g.start))}`))].sort().join(',');
  useEffect(() => {
    if (!pollKey) return;
    let stop = false;
    const tick = async () => {
      if (document.hidden) return;
      try {
        const rs = await Promise.all(pollKey.split(',').map((k) => { const [l, d] = k.split(':'); return fetchDay(l as 'nfl' | 'nba', d); }));
        if (stop) return;
        setScores((m) => { const n = new Map(m); for (const r of rs) for (const g of r.games) n.set(g.id, g); return n; });
        setLiveAt(new Date().toISOString()); setLiveError(null);
      } catch (e) { if (!stop) setLiveError((e as Error).message); }
    };
    void tick();
    const t = setInterval(tick, 30000);
    const vis = () => { if (!document.hidden) void tick(); };
    document.addEventListener('visibilitychange', vis);
    return () => { stop = true; clearInterval(t); document.removeEventListener('visibilitychange', vis); };
  }, [pollKey]);

  const games = useMemo(() => (index?.games ?? []).map((c) => { const g = scores.get(c.id); return g ? overlay(c, g) : c; }), [index, scores]);

  // ---- 100,000 simulations from the current score, in a background worker ----
  const worker = useRef<Worker | null>(null);
  const waiting = useRef(new Map<string, (d: SimDone) => void>());
  const runLive = useCallback((job: SimJob) => new Promise<SimDone>((res, rej) => {
    try {
      if (!worker.current) {
        worker.current = new Worker(new URL('../lib/client/sim.worker.ts', import.meta.url), { type: 'module' });
        worker.current.onmessage = (e: MessageEvent<SimDone>) => { waiting.current.get(e.data.key)?.(e.data); waiting.current.delete(e.data.key); };
      }
      waiting.current.set(job.key, res);
      worker.current.postMessage(job);
    } catch (e) { rej(e as Error); }
  }), []);
  useEffect(() => () => { worker.current?.terminate(); worker.current = null; }, []);
  const asked = useRef(new Map<string, string>());
  useEffect(() => {
    for (const g of games) {
      const s = g.status === 'live' && g.sim ? liveState(g) : null;
      if (!s || !g.sim) continue;
      const key = `${g.id}#${JSON.stringify(s)}`;
      if (asked.current.get(g.id) === key) continue;
      asked.current.set(g.id, key);
      void runLive({ key, base: g.sim.live, seed: liveSeed(g, s), state: s }).then((d) => {
        if (asked.current.get(g.id) === d.key) setLive((m) => ({ ...m, [g.id]: d }));
      }).catch(() => {});
    }
  }, [games, runLive]);

  // ---- Preferences ----
  const keep = <T,>(k: string, set: (v: T) => void) => (v: T) => { set(v); write(k, v); };
  const setBook = keep<BookId>('book', setBookRaw), setSlip = keep<Leg[]>('slip', setSlipRaw), setStake = keep<number>('stake', setStakeRaw);

  // ---- Same-game counts ----
  const rawRef = useRef(raw);
  rawRef.current = raw;
  const joints = useMemo(() => {
    const m: JointMap = new Map();
    for (const [id, j] of raw) {
      const g = index?.games.find((x) => x.id === id), o = g?.odds[book];
      m.set(id, g ? blendedJoint(j, priceGame(j, o, index!.weights[g.league]), o) : j);
    }
    return m;
  }, [raw, index, book]);
  const needJoints = useCallback(async (ids: string[]): Promise<JointMap> => {
    const miss = ids.filter((id) => !rawRef.current.has(id));
    const got = await Promise.all(miss.map(async (id) => [id, (await loadGame(id)).joint] as const));
    const all = new Map(rawRef.current);
    for (const [id, j] of got) all.set(id, j);
    if (got.length) { rawRef.current = all; setRaw(all); }
    const m: JointMap = new Map();
    for (const id of ids) {
      const j = all.get(id)!, g = index?.games.find((x) => x.id === id), o = g?.odds[book];
      m.set(id, g ? blendedJoint(j, priceGame(j, o, index!.weights[g.league]), o) : j);
    }
    return m;
  }, [index, book]);

  // Keep slip prices in step with the latest odds. A leg whose line moved or whose game started is kept but flagged by the slip.
  const current = useMemo(() => new Map(games.flatMap((g) => legsOf(g, book)).map((l) => [l.key, l])), [games, book]);
  const slipNow = useMemo(() => slip.map((l) => current.get(l.key) ?? l), [slip, current]);
  const dupes = useMemo(() => slipNow.map((l) => l.gameId).filter((id, i, a) => a.indexOf(id) !== i).join(), [slipNow]);
  const [mathError, setMathError] = useState<string | null>(null);
  useEffect(() => {
    setMathError(null);
    if (dupes) needJoints([...new Set(dupes.split(','))]).catch(() => setMathError('Could not load the saved simulations for these same-game legs.'));
  }, [dupes, needJoints]);
  const math = useMemo(() => {
    if (!slipNow.length) return null;
    try { return parlayMath(slipNow, joints); } catch { return null; }
  }, [slipNow, joints]);

  const toggle = (l: Leg) => {
    setNotice(null);
    if (slip.some((x) => x.key === l.key)) { setSlip(slip.filter((x) => x.key !== l.key)); return; }
    if (Date.parse(l.start) <= Date.now()) { setNotice('That game has already started, so it can\u2019t go in a parlay.'); return; }
    const same = slip.filter((x) => x.gameId === l.gameId);
    if (!same.length) {
      if (slip.length >= 12) { setNotice('A parlay can have up to 12 legs.'); return; }
      setSlip([...slip, l]);
      return;
    }
    if (!sameGame) {
      setSlip([...slip.filter((x) => x.gameId !== l.gameId), l]);
      setNotice(`Swapped your ${l.matchup} pick. Turn on same-game legs to keep more than one.`);
      return;
    }
    const market = same.find((x) => x.sel.market === l.sel.market);
    if (market) { setSlip([...slip.filter((x) => x.key !== market.key), l]); return; }
    void needJoints([l.gameId]).then((m) => {
      const j = m.get(l.gameId);
      const bad = same.map((x) => ({ x, c: conflict(x, l, j) })).find((r) => r.c);
      if (bad) setNotice(bad.c === 'contradiction' ? `${l.label} and ${bad.x.label} can\u2019t both win.` : `${bad.x.label} already covers ${l.label}, so adding both changes nothing.`);
      else setSlip([...slip, l]);
    }).catch(() => setNotice('Could not load that game\u2019s simulations. Try again.'));
  };
  const setSameGame = (v: boolean) => {
    setSameGameRaw(v); write('sameGame', v);
    if (!v) setSlip(slip.filter((l, i) => slip.findIndex((x) => x.gameId === l.gameId) === i));
  };
  const save = (m: ParlayMath, st: number) => {
    const id = `${Date.now().toString(36)}${Math.random().toString(36).slice(2, 6)}`;
    const next = [{ id, savedAt: new Date().toISOString(), stake: st, dec: m.dec, p: m.p, estimate: m.estimate, legs: m.legs, book }, ...saved].slice(0, 100);
    setSaved(next); write('saved', next);
  };
  const removeSaved = (id: string) => { const n = saved.filter((s) => s.id !== id); setSaved(n); write('saved', n); };

  const v: Ctx = {
    index, games, error, reload: load, results, resultsError, loadResults, live, liveAt, liveError, book, setBook, now, slip: slipNow, toggle, setSlip, has: (k) => slip.some((l) => l.key === k),
    sameGame, setSameGame, joints, needJoints, math, mathError, notice, setNotice, stake, setStake, saved, save, removeSaved, drawer, setDrawer, runLive,
  };
  return <C.Provider value={v}><div data-ready={ready}>{children}</div></C.Provider>;
}
