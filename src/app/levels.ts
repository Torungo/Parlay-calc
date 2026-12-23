/**
 * The app is a stack of layers. Esc and the browser's Back button both take off the top one.
 * `HistorySync` keeps the browser history exactly as deep as that stack.
 */
import { useApp } from '@/state/app';
import { setShell, useShell } from './shell';
import type { Layer } from './shortcuts';

type AppState = Pick<ReturnType<typeof useApp.getState>, 'view' | 'open' | 'saving' | 'palette'>;
type ShellState = ReturnType<typeof useShell.getState>;

/** Bottom to top. The last one is what I am looking at. */
export function layersOf(a: AppState, s: ShellState): Layer[] {
  const l: Layer[] = ['map'];
  if (a.view === 'crate' || (a.view !== 'map' && s.under === 'crate')) l.push('crate');
  if (a.view === 'shelf' || a.view === 'playlist') l.push('shelf');
  if (a.view === 'playlist') l.push('playlist');
  if (a.open && !s.leaving) l.push('record');
  if (s.setup) l.push('setup');
  if (a.saving) l.push('save');
  if (s.filters) l.push('filters');
  if (a.palette) l.push('palette');
  if (s.help) l.push('help');
  return l;
}
export const layers = (): Layer[] => layersOf(useApp.getState(), useShell.getState());
export const topLayer = (): Layer => layers().at(-1)!;

/** Takes off the top layer. False on the bare map. */
export function stepBack(): boolean {
  const app = useApp.getState();
  switch (topLayer()) {
    case 'help': setShell({ help: false }); break;
    case 'palette': app.setPalette(false); break;
    case 'filters': setShell({ filters: false }); break;
    case 'save': app.endSave(); break;
    case 'setup': setShell({ setup: false }); break;
    case 'record': putBack(); break;
    case 'playlist': app.toShelf(); break;
    case 'shelf': closeShelf(); break;
    case 'crate': app.toMap(); break;
    case 'map': return false;
  }
  return true;
}

/** The record view knows how to slide the record back in on Esc, so ask it. Without one on screen, just close. */
function putBack(): void {
  const view = typeof document === 'undefined' ? null : document.querySelector('.rec[role="dialog"]');
  if (!view) { useApp.getState().closeRecord(); return; }
  setShell({ leaving: true });
  view.dispatchEvent(new KeyboardEvent('keydown', { key: 'Escape', bubbles: true, cancelable: true }));
}

/** Closing my crates goes back to the country crate if that is where I came from. */
export function closeShelf(): void {
  if (useShell.getState().under === 'crate') useApp.setState({ view: 'crate', open: null });
  else useApp.getState().toMap();
}

/** Remembers what the shelf was opened from, and notices when a record is really gone. */
export const watchLayers = (): (() => void) => useApp.subscribe((s, p) => {
  if (s.open !== p.open && useShell.getState().leaving) setShell({ leaving: false });
  if (s.view === p.view) return;
  if (s.view === 'map' || s.view === 'crate') setShell({ under: 'map' });
  else if (p.view === 'crate' || p.view === 'map') setShell({ under: p.view });
});

type Hist = Pick<History, 'state' | 'pushState' | 'replaceState' | 'go'>;
type Mark = { crate: string; depth: number };

/**
 * One history entry per layer above the map.
 * Going back in the browser takes layers off. Closing a layer in the app walks the history back, and until the
 * browser confirms that (it is asynchronous) nothing else is written.
 */
export class HistorySync {
  private pos = 0;
  private walking = false;
  constructor(private h: Hist, private id: string, private depth: () => number, private back: () => boolean) {
    h.replaceState({ crate: id, depth: 0 } satisfies Mark, '');
    this.update();
  }
  /** Call after every change of the layers. */
  update = (): void => {
    if (this.walking) return;
    const want = this.depth();
    while (this.pos < want) this.h.pushState({ crate: this.id, depth: ++this.pos } satisfies Mark, '');
    if (this.pos > want) { this.walking = true; this.h.go(want - this.pos); this.pos = want; }
  };
  /** Call on popstate. */
  popped = (state: unknown): void => {
    if (this.walking) { this.walking = false; this.update(); return; }
    const m = state as Mark | null;
    if (m?.crate !== this.id) { // an entry from before a reload: make it the bottom one
      this.h.replaceState({ crate: this.id, depth: 0 } satisfies Mark, '');
      this.pos = 0;
    } else if (m.depth > this.pos) { // Forward: a closed layer cannot be brought back, so return
      this.walking = true;
      this.h.go(this.pos - m.depth);
      return;
    } else this.pos = m.depth;
    while (this.depth() > this.pos && this.back());
    this.update();
  };
}
