import { useEffect } from 'react';
import { togglePlayback } from '@/player';
import { useApp } from '@/state/app';
import { usePlayer } from '@/state/player';
import { setShell } from './shell';
import { focusOf, route, type Action, type Layer } from './shortcuts';
import { stepBack, topLayer } from './levels';

/** The open crate already knows how to flip, pull and save with its own keys. Hand it the key, wherever the focus is. */
const toCrate = (layer: Layer, key: string): boolean => {
  const list = document.querySelector<HTMLElement>(`.app-${layer} .crate-list`);
  if (!list) return false;
  list.dispatchEvent(new KeyboardEvent('keydown', { key, bubbles: true, cancelable: true }));
  return true;
};

function savePlaying(): boolean {
  const { item } = usePlayer.getState();
  if (!item) return false;
  const track = item.track && { artist: null, credits: [], heading: false, ...item.track };
  useApp.getState().requestSave({ card: item.release, track, video: item.video, from: document.querySelector('.play-cover')?.getBoundingClientRect() ?? null });
  return true;
}
/** S: the open record, then the sleeve in front of me, then whatever is playing. */
function save(layer: Layer): boolean {
  const app = useApp.getState();
  if (layer === 'record' && app.open) {
    const { item } = usePlayer.getState(), { card } = app.open;
    app.requestSave({ card, track: null, video: item?.release.id === card.id && !item.track ? item.video : null, from: document.querySelector('.rec-sleeve')?.getBoundingClientRect() ?? app.open.from });
    return true;
  }
  if (layer === 'crate' && app.crate?.cards.length && toCrate(layer, 's')) return true;
  return savePlaying();
}

/** False when there was nothing to do, so the browser keeps its own meaning of the key. */
function run(action: Action, layer: Layer): boolean {
  const app = useApp.getState();
  switch (action) {
    case 'toggle': if (!usePlayer.getState().item) return false; togglePlayback(); return true;
    case 'left': return toCrate(layer, 'ArrowLeft');
    case 'right': return toCrate(layer, 'ArrowRight');
    case 'pull': return toCrate(layer, 'Enter');
    case 'back': return stepBack();
    case 'save': return save(layer);
    case 'dig': void app.digOne(); return true;
    case 'search': app.setPalette(!app.palette); return true;
    case 'help': setShell({ help: true }); return true;
  }
}

/** The app's only keyboard listener. What each key does is in shortcuts.ts. */
export function useKeys(): void {
  useEffect(() => {
    const down = (e: KeyboardEvent) => {
      const layer = topLayer();
      const action = route({ key: e.key, ctrl: e.ctrlKey, meta: e.metaKey, alt: e.altKey, repeat: e.repeat, handled: e.defaultPrevented || e.isComposing, focus: focusOf(e.target) }, layer);
      if (!action) return;
      if (run(action, layer) || action === 'search') e.preventDefault();
    };
    window.addEventListener('keydown', down);
    return () => window.removeEventListener('keydown', down);
  }, []);
}
