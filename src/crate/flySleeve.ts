import type { FlySleeve } from '@/props';
import { isCalm } from '@/lib/motion';
import { MINI } from './mini';

const FLIGHT = 520, DROP = 380;
const ease = (t: number) => (t < 0.5 ? 4 * t ** 3 : 1 - (-2 * t + 2) ** 3 / 2);

/** Arc from one place on screen into a crate. `to` is the crate: the sleeve goes down behind its front board. */
export const flySleeve: FlySleeve = async ({ cover, from, to }) => {
  if (isCalm() || !from.width || !to.width || typeof document.body.animate !== 'function') return;
  const layer = document.createElement('div'), sleeve = document.createElement('div');
  const size = from.width, end = (to.width * MINI.landing.width) / size;
  layer.setAttribute('aria-hidden', 'true');
  layer.style.cssText = 'position:fixed;inset:0;z-index:var(--z-toast);pointer-events:none;overflow:hidden';
  sleeve.style.cssText = `position:absolute;left:0;top:0;width:${size}px;height:${size}px;transform-origin:50% 50%;border-radius:var(--r-sleeve);background:var(--card);box-shadow:var(--shadow-sleeve);will-change:transform`;
  if (cover) { const im = new Image(); im.src = cover; im.alt = ''; im.style.cssText = 'width:100%;height:100%;object-fit:cover;display:block;border-radius:inherit'; im.onerror = () => im.remove(); sleeve.append(im); }
  layer.append(sleeve); document.body.append(layer);
  try {
    // Everything below is about the sleeve's middle.
    const a = { x: from.left + from.width / 2, y: from.top + from.height / 2 };
    const half = (size * end) / 2, mouth = to.top + to.height * MINI.landing.mouth; // top of the front board
    const b = { x: to.left + to.width / 2, y: Math.max(half * 0.5, to.top - half * 0.75) };
    const high = Math.min(a.y, b.y), over = Math.min(170, 50 + Math.hypot(b.x - a.x, b.y - a.y) * 0.16);
    const peak = Math.min(high, Math.max(size * 0.45, high - over)); // over the higher end, but not out of the window
    const c = { x: (a.x + b.x) / 2, y: Math.max(Math.min(high, half), 2 * peak - (a.y + b.y) / 2) };
    const at = (x: number, y: number, s: number, r: number, lean = 0) => `translate3d(${x - size / 2}px,${y - size / 2}px,0) perspective(900px) rotateZ(${r}deg) rotateX(${lean}deg) scale(${s})`;
    const swing = Math.max(-9, Math.min(9, (b.x - a.x) / 60));
    const frames = Array.from({ length: 25 }, (_, i) => {
      const k = i / 24, t = ease(k), u = 1 - t;
      return { transform: at(u * u * a.x + 2 * u * t * c.x + t * t * b.x, u * u * a.y + 2 * u * t * c.y + t * t * b.y, 1 + (end - 1) * t, swing * Math.sin(Math.PI * t), 16 * Math.sin(Math.PI * t)) };
    });
    await sleeve.animate(frames, { duration: FLIGHT, easing: 'linear', fill: 'forwards' }).finished;
    // Behind the front board from here on.
    layer.style.clipPath = `inset(0 0 ${Math.max(0, innerHeight - mouth)}px 0)`;
    const rest = to.top + to.height * MINI.landing.top + half; // its top edge ends level with the others
    await sleeve.animate([
      { transform: at(b.x, b.y, end, 0), easing: 'cubic-bezier(.5,0,.9,.6)' },
      { transform: at(b.x, rest + half * 0.07, end, 0.6), offset: 0.52, easing: 'ease-out' },
      { transform: at(b.x, rest - half * 0.035, end, -0.4), offset: 0.76, easing: 'ease-in-out' },
      { transform: at(b.x, rest, end, 0) },
    ], { duration: DROP, fill: 'forwards' }).finished;
    void sleeve.animate([{ opacity: 1 }, { opacity: 0 }], { duration: 160, fill: 'forwards' }).finished.catch(() => undefined).then(() => layer.remove());
  } catch { layer.remove(); }
};
