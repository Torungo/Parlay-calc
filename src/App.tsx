import { useEffect, useRef, useState } from 'react';
import { follow } from './core/address';
import { direct } from './core/director';
import { hold } from './core/still';
import { Stage } from './core/stage';
import { go } from './core/store';
import { createCrate } from './crate';
import { createPlanet } from './planet';
import { Ui } from './ui';

/** The canvas with the planet and the crate, and the page on top of it. */
export function App() {
  const canvas = useRef<HTMLCanvasElement>(null), [stage, setStage] = useState<Stage | null>(null), [flat, setFlat] = useState(false), [life, setLife] = useState(0);
  useEffect(() => { let off = () => {}, gone = false; void go.start().then(() => { if (!gone) off = follow(); }); return () => { gone = true; off(); }; }, []);
  useEffect(() => {
    const ask = new URLSearchParams(location.search), dev = import.meta.env.DEV || import.meta.env.VITE_LAB === '1'; // the second: a finished build that a script can time
    let s: Stage | null = null, stop = () => {};
    try {
      if (dev && ask.has('flat')) throw new Error('no-webgl');
      s = new Stage(canvas.current!, { calm: matchMedia('(prefers-reduced-motion: reduce)').matches, still: dev && ask.has('still') });
      const planet = createPlanet(s), crate = createCrate(s);
      s.add(planet, crate); stop = direct(s, { planet, crate }); setStage(s);
    } catch (e) { if (dev) console.error(e); s?.dispose(); s = null; setFlat(true); } // the page works without the picture
    if (dev) hold(s);
    // The system can take the graphics card away (sleep, a driver update). When it comes back, everything is built again.
    const at = canvas.current!, lost = (e: Event) => { e.preventDefault(); stop(); s?.dispose(); setStage(null); }, back = () => setLife((n) => n + 1);
    at.addEventListener('webglcontextlost', lost); at.addEventListener('webglcontextrestored', back);
    return () => { at.removeEventListener('webglcontextlost', lost); at.removeEventListener('webglcontextrestored', back); stop(); s?.dispose(); };
  }, [life]);
  return <><canvas ref={canvas} className="stage" aria-hidden="true" hidden={flat} /><Ui stage={stage} flat={flat} /></>;
}
