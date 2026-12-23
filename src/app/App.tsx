import { useEffect, useState } from 'react';
import { AnimatePresence, motion } from 'motion/react';
import { api } from '@shared/api';
import type { Entry } from '@shared/types';
import { RecordView } from '@/crate';
import { CountrySearch, WorldMap } from '@/map';
import { PlayerBar } from '@/player';
import { PlaylistView, SampleTools, SaveSheet, Shelf, usePlaylists } from '@/playlists';
import { useApp } from '@/state/app';
import { toast } from '@/state/toasts';
import { Button, Toasts } from '@/ui';
import { CrateLayer } from './CrateLayer';
import { Help } from './Help';
import { HistorySync, layers, stepBack, watchLayers } from './levels';
import { failNote } from './sentences';
import { Setup } from './Setup';
import { Sheet } from './Sheet';
import { setShell, useShell } from './shell';
import { DigButtons, TopStrip } from './TopStrip';
import { useCounts } from './useCounts';
import { useKeys } from './useKeys';
import './app.css';

const SEEN = 'world-crate.opened-a-country';
const hasSeen = () => { try { return localStorage.getItem(SEEN) !== null; } catch { return false; } };

/** Is the local server there, and does it have a token? Keeps asking only while the server is silent. */
function useStatus(): { down: boolean; retry: () => void } {
  const [down, setDown] = useState(false);
  const [round, setRound] = useState(0);
  useEffect(() => {
    let timer: ReturnType<typeof setTimeout> | undefined, stop = false;
    const ask = async () => {
      try {
        const status = await api.status();
        if (stop) return;
        setDown(false);
        useApp.setState({ status });
        if (!status.token || status.tokenValid === false) setShell({ setup: true });
      } catch { if (!stop) { setDown(true); timer = setTimeout(ask, 5000); } }
    };
    void ask();
    return () => { stop = true; clearTimeout(timer); };
  }, [round]);
  return { down, retry: () => setRound((n) => n + 1) };
}

/** Dig and Take me anywhere can fail while no crate is open to say so. */
function useLooseErrors(): void {
  useEffect(() => useApp.subscribe((s, p) => {
    if (!s.crateError || s.crateError === p.crateError || s.view === 'crate') return;
    const { code } = s.crateError;
    useApp.setState({ crateError: null });
    if (code === 'no_token' || code === 'bad_token') setShell({ setup: true });
    else toast(code === 'not_found' ? 'Nothing found for these filters' : failNote({ code, message: '' }).title);
  }), []);
}

/** Browser Back takes off one layer, the same as Esc. */
function useHistory(): void {
  useEffect(() => {
    const unwatch = watchLayers();
    const sync = new HistorySync(window.history, String(Date.now()), () => layers().length - 1, stepBack);
    const popped = (e: PopStateEvent) => sync.popped(e.state);
    window.addEventListener('popstate', popped);
    const offs = [useApp.subscribe(sync.update), useShell.subscribe(sync.update), unwatch];
    return () => { window.removeEventListener('popstate', popped); offs.forEach((f) => f()); };
  }, []);
}

export function App() {
  const view = useApp((s) => s.view);
  const country = useApp((s) => s.country);
  const counts = useApp((s) => s.counts);
  const open = useApp((s) => s.open);
  const palette = useApp((s) => s.palette);
  const { goTo, setPalette, closeRecord } = useApp.getState();
  const { help, setup } = useShell();
  const status = useStatus();
  const covered = view !== 'map' || open !== null;
  useCounts(!covered && !status.down);
  useLooseErrors();
  useHistory();
  useKeys();

  const [fresh, setFresh] = useState(() => !hasSeen());
  useEffect(() => {
    if (view !== 'crate' || !fresh) return;
    setFresh(false);
    try { localStorage.setItem(SEEN, '1'); } catch { /* then the hint shows again next time */ }
  }, [view, fresh]);

  return (
    <div className="app" data-view={view}>
      <main className="app-map" aria-label="World map">
        <WorldMap selected={view === 'crate' ? country : null} counts={counts} onSelect={goTo} covered={covered} />
      </main>
      <TopStrip />
      {!covered && (
        <div className="app-foot">
          <MapNote down={status.down} onRetry={status.retry} fresh={fresh} />
          <DigButtons className="app-thumb" />
        </div>
      )}
      <AnimatePresence>
        {view === 'crate' && <CrateLayer key="crate" />}
        {view === 'shelf' && <Sheet key="shelf" className="app-shelf" label="Your crates"><Shelf /></Sheet>}
        {view === 'playlist' && <Sheet key="playlist" className="app-playlist" label="Open crate"><PlaylistView /></Sheet>}
      </AnimatePresence>
      {open && <RecordView key={open.card.id} card={open.card} from={open.from} entry={open.entry} onClose={closeRecord}>{open.entry && <EntryTools entry={open.entry} />}</RecordView>}
      <SaveSheet />
      <PlayerBar />
      <CountrySearch open={palette} counts={counts} onClose={() => setPalette(false)} onSelect={goTo} />
      <AnimatePresence>
        {setup && <Setup key="setup" />}
        {help && <Help key="help" />}
      </AnimatePresence>
      <Toasts />
    </div>
  );
}

/** Markers, tempo and tags, when the open record comes from a samples crate. */
function EntryTools({ entry }: { entry: Entry }) {
  const samples = usePlaylists((s) => s.list.find((p) => p.id === entry.playlistId)?.type === 'samples');
  const keep = (e: Entry) => { const { open } = useApp.getState(); if (open?.entry?.id === e.id) useApp.setState({ open: { ...open, entry: e } }); };
  return samples ? <SampleTools entry={entry} onChange={keep} /> : null;
}

/** One line on the open map, the most important thing only. */
function MapNote({ down, onRetry, fresh }: { down: boolean; onRetry: () => void; fresh: boolean }) {
  const token = useApp((s) => s.status?.token);
  const refused = useApp((s) => s.status?.token === true && s.status.tokenValid === false);
  const setup = useShell((s) => s.setup);
  const say = down ? <><span>World Crate is not running. Start it with <code>npm start</code>.</span><Button onClick={onRetry}>Try again</Button></>
    : token === false || refused ? <><span>{refused ? 'Discogs did not accept your token.' : 'Discogs is not connected yet.'}</span><Button onClick={() => setShell({ setup: true })}>Show the steps</Button></>
      : fresh ? <><span className="app-mouse">Click a country to open its crate, or press Ctrl K and type its name.</span><span className="app-touch">Tap a country to open its crate, or search for it at the top.</span></> : null;
  if (!say || setup) return null;
  return <motion.p className="app-hint" role="status" initial={{ opacity: 0 }} animate={{ opacity: 1 }} transition={{ duration: 0.2 }}>{say}</motion.p>;
}
