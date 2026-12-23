import { buildWorld, type CountriesTopology } from './build';
import type { Palette } from './heat';
import { Painter, type Job } from './painter';

export type Load = { url: string; palette: Palette };
let painter: Painter | null = null;

/** First message: fetch and project the map, and hand the outlines to the page. Every later one: draw a picture of it. */
self.onmessage = async ({ data }: MessageEvent<Load | Job>) => {
  if ('url' in data) {
    try {
      const r = await fetch(data.url);
      if (!r.ok) throw new Error(`Map file: ${r.status}`);
      const world = buildWorld((await r.json()) as CountriesTopology);
      painter = new Painter(world, data.palette);
      self.postMessage(world);
    } catch (error) { self.postMessage(String(error)); }
    return;
  }
  const painted = painter!.paint(data);
  self.postMessage(painted, { transfer: [painted.bitmap] });
};
