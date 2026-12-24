import { useEffect, useRef, useState } from 'react';
import { direct } from './core/director';
import { hold } from './core/still';
import { Stage } from './core/stage';
import { go } from './core/store';
import { createCrate } from './crate';
import { createPlanet } from './planet';
import { Ui } from './ui';

/** The canvas with the planet and the crate, and the page on top of it. */
export function App() {
  const canvas = useRef<HTMLCanvasElement>(null), [stage, setStage] = useState<Stage | null>(null), [flat, setFlat] = useState(false);
  useEffect(() => {
    const ask = new URLSearchParams(location.search), dev = import.meta.env.DEV;
    let s: Stage | null = null, stop = () => {};
    try {
      if (dev && ask.has('flat')) throw new Error('no-webgl');
      s = new Stage(canvas.current!, { calm: matchMedia('(prefers-reduced-motion: reduce)').matches, still: dev && ask.has('still') });
      const planet = createPlanet(s), crate = createCrate(s);
      s.add(planet, crate); stop = direct(s, { planet, crate }); setStage(s);
    } catch (e) { if (dev) console.error(e); s?.dispose(); s = null; setFlat(true); } // the page works without the picture
    if (dev) hold(s);
    void go.start();
    return () => { stop(); s?.dispose(); };
  }, []);
  return <><canvas ref={canvas} className="stage" aria-hidden="true" hidden={flat} /><Ui stage={stage} flat={flat} /></>;
}
