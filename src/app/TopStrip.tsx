import { FilterBar } from '@/filters';
import { useApp } from '@/state/app';
import { Button, Icon } from '@/ui';
import { layers } from './levels';
import { setShell } from './shell';

/** Dig and Take me anywhere. In the strip on wide windows, at the thumb on phones. */
export function DigButtons({ className = '' }: { className?: string }) {
  const busy = useApp((s) => s.busy);
  const { digOne, anywhere } = useApp.getState();
  return (
    <div className={`app-digs ${className}`}>
      <Button icon="globe" kind="quiet" className="app-any" title="A random country, genre and decade" disabled={!!busy} aria-busy={busy === 'anywhere'} onClick={() => void anywhere()}><span className="app-word">Take me anywhere</span></Button>
      <Button icon="dig" kind="main" className="app-dig" title="One random record within your filters (D)" disabled={!!busy} aria-busy={busy === 'dig'} onClick={() => void digOne()}><span className="app-word">Dig</span></Button>
    </div>
  );
}

export function TopStrip() {
  const view = useApp((s) => s.view);
  const { setPalette, toShelf, toMap } = useApp.getState();
  const crates = view === 'shelf' || view === 'playlist';
  return (
    <header className="app-top">
      <button type="button" className="app-name" title="Back to the map" onClick={() => { if (layers().length > 1) toMap(); }}>World Crate</button>
      <FilterBar />
      <span className="app-gap" />
      <button type="button" className="app-find" onClick={() => setPalette(true)} aria-keyshortcuts="Control+K"><Icon name="search" /><span className="app-word">Find a country</span><kbd className="app-word">Ctrl K</kbd></button>
      <Button icon="crate" kind="quiet" className="app-crates" aria-pressed={crates} title="Your crates" onClick={toShelf}><span className="app-word">Your crates</span></Button>
      <DigButtons />
      <button type="button" className="iconbtn app-help-open" aria-label="Keyboard shortcuts" title="Keyboard shortcuts (?)" onClick={() => setShell({ help: true })}>?</button>
    </header>
  );
}
