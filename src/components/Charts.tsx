'use client';
import { useEffect, useRef, useState } from 'react';
import type { Dist } from '@/lib/engine/joint';
import { pct } from '@/lib/client/format';

const still = () => typeof window !== 'undefined' && window.matchMedia('(prefers-reduced-motion: reduce)').matches;

/** 0..1 over `ms`, once per `key`. Jumps straight to 1 with reduced motion. */
function useFill(key: string, ms = 1300): number {
  const [t, setT] = useState(0);
  useEffect(() => {
    if (still()) { setT(1); return; }
    let raf = 0;
    const t0 = performance.now();
    const f = (n: number) => { const x = Math.min(1, (n - t0) / ms); setT(x); if (x < 1) raf = requestAnimationFrame(f); };
    raf = requestAnimationFrame(f);
    return () => cancelAnimationFrame(raf);
  }, [key, ms]);
  return t;
}
const jitter = (i: number) => { const x = Math.sin(i * 127.1 + 3.7) * 43758.5453; return x - Math.floor(x); };

export type HistProps = {
  dist: Dist; n: number; id: string;
  color: (v: number) => string;
  /** Position of the sportsbook number on the axis. */
  mark?: { at: number; label: string } | null;
  axis: (v: number) => string;
  describe: (v: number) => string;
  leftLabel?: string; rightLabel?: string; title: string; step?: number;
};

/** Bars fill unevenly, as if simulated games are landing, then settle on the real counts. */
export function Histogram({ dist, n, id, color, mark, axis, describe, leftLabel, rightLabel, title, step = 1 }: HistProps) {
  const t = useFill(id);
  const [hover, setHover] = useState<number | null>(null);
  const box = useRef<SVGSVGElement>(null);
  // Trim the far tails (0.15% each side) so the shape is readable; the table keeps everything.
  let a = 0, b = dist.counts.length - 1, s = 0;
  while (a < b && (s += dist.counts[a]) < n * 0.0015) a++;
  s = 0;
  while (b > a && (s += dist.counts[b]) < n * 0.0015) b--;
  const lo = Math.floor((dist.lo + a) / step) * step, hi = dist.lo + b;
  const bars: { v: number; c: number }[] = [];
  for (let v = lo; v <= hi; v += step) { let c = 0; for (let k = 0; k < step; k++) c += dist.counts[v + k - dist.lo] ?? 0; bars.push({ v, c }); }
  const W = 720, H = 250, T = 30, B = 26, bw = W / bars.length, max = Math.max(...bars.map((x) => x.c)) * 1.04;
  const x = (v: number) => ((v - lo) / step) * bw;
  const landed = Math.round(n * (1 - (1 - t) ** 2));
  const ticks: number[] = [];
  const every = [5, 7, 10, 14, 20, 25].find((k) => (hi - lo) / k <= 8) ?? 30;
  for (let v = Math.ceil(lo / every) * every; v <= hi; v += every) ticks.push(v);
  const at = (cx: number) => { const r = box.current!.getBoundingClientRect(); return Math.max(0, Math.min(bars.length - 1, Math.floor(((cx - r.left) / r.width) * bars.length))); };
  const h = hover == null ? null : bars[hover];
  const mx = mark ? Math.max(4, Math.min(W - 4, x(mark.at) + (step === 1 ? bw / 2 : 0))) : 0;
  return (
    <figure>
      <div className="flex min-h-6 items-baseline justify-between gap-3 text-[15px]">
        <span className="text-fog">{leftLabel}</span>
        <span className="text-center font-semibold" aria-live="polite">{h ? `${describe(h.v)}: ${pct(h.c / n, 1)}` : t < 1 ? `${landed.toLocaleString()} games` : ''}</span>
        <span className="text-right text-fog">{rightLabel}</span>
      </div>
      <svg ref={box} viewBox={`0 0 ${W} ${H}`} className="w-full touch-pan-y" role="img" aria-label={title} onPointerMove={(e) => setHover(at(e.clientX))} onPointerDown={(e) => setHover(at(e.clientX))} onPointerLeave={() => setHover(null)}>
        <line x1={0} x2={W} y1={H - B + 0.5} y2={H - B + 0.5} stroke="var(--color-seam)" />
        {bars.map((d, i) => {
          const p = Math.max(0, Math.min(1, t * (1.15 + 0.85 * jitter(i)) - 0.15 * jitter(i + 99)));
          const hh = (d.c / max) * (H - T - B) * (1 - (1 - p) ** 2);
          return <rect key={d.v} x={i * bw + Math.min(0.75, bw * 0.12)} width={Math.max(0.5, bw - Math.min(1.5, bw * 0.24))} y={H - B - hh} height={hh} rx={Math.min(2, bw / 4)} fill={color(d.v)} opacity={hover == null || hover === i ? 1 : 0.5} />;
        })}
        {mark && (
          <g>
            <line x1={mx} x2={mx} y1={T - 8} y2={H - B} stroke="var(--color-chalk)" strokeWidth={2} strokeDasharray="5 4" />
            <text x={mx} y={T - 14} textAnchor={mx < 110 ? 'start' : mx > W - 110 ? 'end' : 'middle'} fill="var(--color-chalk)" fontSize={15} fontWeight={650}>{mark.label}</text>
          </g>
        )}
        {ticks.map((v) => <text key={v} x={Math.max(12, Math.min(W - 12, x(v) + bw / 2))} y={H - 7} textAnchor="middle" fill="var(--color-fog)" fontSize={14}>{axis(v)}</text>)}
      </svg>
      <details className="mt-1 text-sm text-fog">
        <summary className="inline-flex min-h-9 items-center underline decoration-seam underline-offset-4">Show as a table</summary>
        <div className="mt-2 max-h-56 overflow-auto rounded border border-seam">
          <table className="w-full text-left"><thead><tr><th className="px-3 py-1.5 font-semibold">Result</th><th className="px-3 py-1.5 text-right font-semibold">Games out of {n.toLocaleString()}</th></tr></thead>
            <tbody>{bars.filter((d) => d.c).map((d) => <tr key={d.v} className="border-t border-seam"><td className="px-3 py-1">{describe(d.v)}</td><td className="px-3 py-1 text-right">{Math.round(d.c).toLocaleString()}</td></tr>)}</tbody></table>
        </div>
      </details>
    </figure>
  );
}

/** Small margin chart on each game card: away wins left of center, home wins right of center. */
export function Spark({ spark, home, away, line, id }: { spark: { lo: number; step: number; counts: number[] }; home: string; away: string; line: number | null; id: string }) {
  const t = useFill(id, 1000);
  const n = spark.counts.length, max = Math.max(...spark.counts), W = 310, H = 46, bw = W / n;
  const x = line == null ? null : ((-line - spark.lo) / (n * spark.step)) * W;
  return (
    <svg viewBox={`0 0 ${W} ${H}`} preserveAspectRatio="none" className="h-12 w-full" aria-hidden>
      {spark.counts.map((c, i) => {
        const mid = spark.lo + (i + 0.5) * spark.step, p = Math.max(0, Math.min(1, t * (1.1 + 0.9 * jitter(i))));
        // The center bin covers margins of -1 to +1: split it between both sides.
        const h = (c / max) * (H - 2) * p;
        return Math.abs(mid) < 0.01
          ? <g key={i}><rect x={i * bw + 0.6} width={bw / 2 - 0.6} y={H - h} height={h} fill={away} /><rect x={i * bw + bw / 2} width={bw / 2 - 0.6} y={H - h} height={h} fill={home} /></g>
          : <rect key={i} x={i * bw + 0.6} width={bw - 1.2} y={H - h} height={h} fill={mid > 0 ? home : away} />;
      })}
      {x != null && x > 0 && x < W && <line x1={x} x2={x} y1={0} y2={H} stroke="var(--color-chalk)" strokeWidth={1.5} strokeDasharray="3 3" vectorEffect="non-scaling-stroke" />}
    </svg>
  );
}

export function WinLine({ pts, home, away, homeName, awayName }: { pts: { t: number; label: string; p: number; score: string }[]; home: string; away: string; homeName: string; awayName: string }) {
  const [hv, setHv] = useState<number | null>(null);
  const box = useRef<SVGSVGElement>(null);
  const W = 720, H = 230, B = 8, L = 0, end = Math.max(...pts.map((p) => p.t));
  const x = (t: number) => L + (t / end) * (W - L), y = (p: number) => B + (1 - p) * (H - 2 * B);
  const path = pts.map((p, i) => `${i ? 'L' : 'M'}${x(p.t).toFixed(1)},${y(p.p).toFixed(1)}`).join('');
  const move = (cx: number) => { const r = box.current!.getBoundingClientRect(), t = ((cx - r.left) / r.width) * end; let k = 0; pts.forEach((p, i) => { if (Math.abs(p.t - t) < Math.abs(pts[k].t - t)) k = i; }); setHv(k); };
  const h = pts[hv ?? pts.length - 1];
  return (
    <figure>
      <p className="min-h-6 text-[15px]"><span className="font-semibold">{h.label}, {h.score}</span><span className="text-fog"> {homeName} {pct(h.p)}, {awayName} {pct(1 - h.p)}</span></p>
      <svg ref={box} viewBox={`0 0 ${W} ${H}`} className="mt-1 w-full touch-pan-y" role="img" aria-label={`Win probability for ${homeName} over the game`} onPointerMove={(e) => move(e.clientX)} onPointerDown={(e) => move(e.clientX)} onPointerLeave={() => setHv(null)}>
        <defs><clipPath id="up"><rect x={0} y={0} width={W} height={H / 2} /></clipPath><clipPath id="dn"><rect x={0} y={H / 2} width={W} height={H / 2} /></clipPath></defs>
        <path d={`${path}L${x(end)},${H / 2}L0,${H / 2}Z`} fill={home} opacity={0.45} clipPath="url(#up)" />
        <path d={`${path}L${x(end)},${H / 2}L0,${H / 2}Z`} fill={away} opacity={0.45} clipPath="url(#dn)" />
        <line x1={0} x2={W} y1={H / 2} y2={H / 2} stroke="var(--color-seam)" />
        <path d={path} fill="none" stroke="var(--color-chalk)" strokeWidth={2.5} strokeLinejoin="round" />
        <circle cx={x(h.t)} cy={y(h.p)} r={5} fill="var(--color-chalk)" stroke="var(--color-night)" strokeWidth={2} />
        <text x={6} y={18} fill="var(--color-fog)" fontSize={14}>{homeName} 100%</text>
        <text x={6} y={H - 8} fill="var(--color-fog)" fontSize={14}>{awayName} 100%</text>
      </svg>
    </figure>
  );
}

export type Bin = { p: number; hit: number; n: number };
/** Said vs happened. Points on the diagonal mean the percentages can be taken at face value. */
export function Calibration({ bins, label }: { bins: Bin[]; label: string }) {
  const [hv, setHv] = useState<number | null>(null);
  const W = 340, P = 38, S = W - P - 8, max = Math.max(...bins.map((b) => b.n));
  const x = (v: number) => P + ((v - 0.5) / 0.5) * S, y = (v: number) => 8 + (1 - (v - 0.3) / 0.7) * S;
  const h = hv == null ? null : bins[hv];
  return (
    <figure className="max-w-[24rem]">
      <figcaption className="min-h-12 text-[15px]"><span className="font-semibold">{label}</span><br /><span className="text-fog">{h ? `Said ${pct(h.p)}, happened ${pct(h.hit)} of ${h.n} games` : 'Dots on the dashed line are perfect'}</span></figcaption>
      <svg viewBox={`0 0 ${W} ${W + 6}`} className="w-full" role="img" aria-label={`${label}: ${bins.map((b) => `said ${pct(b.p)}, happened ${pct(b.hit)}, ${b.n} games`).join('; ')}`}>
        {[0.4, 0.6, 0.8, 1].map((v) => <g key={v}><line x1={P} x2={W - 8} y1={y(v)} y2={y(v)} stroke="var(--color-seam)" /><text x={P - 6} y={y(v) + 4} textAnchor="end" fontSize={12} fill="var(--color-fog)">{v * 100}%</text></g>)}
        {[0.5, 0.6, 0.7, 0.8, 0.9, 1].map((v) => <text key={v} x={Math.min(W - 18, x(v))} y={W - 16} textAnchor="middle" fontSize={12} fill="var(--color-fog)">{Math.round(v * 100)}%</text>)}
        <line x1={x(0.5)} y1={y(0.5)} x2={x(1)} y2={y(1)} stroke="var(--color-fog)" strokeDasharray="5 5" />
        {bins.map((b, i) => <circle key={i} cx={x(b.p)} cy={y(Math.max(0.3, b.hit))} r={4 + 9 * Math.sqrt(b.n / max)} fill="var(--color-lamp)" fillOpacity={0.85} stroke="var(--color-field)" strokeWidth={2} onPointerEnter={() => setHv(i)} onPointerDown={() => setHv(i)} onPointerLeave={() => setHv(null)} />)}
        <text x={P + S / 2} y={W + 2} textAnchor="middle" fontSize={12} fill="var(--color-fog)">What the site said</text>
      </svg>
    </figure>
  );
}
