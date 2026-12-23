import { useRef, useState, type FormEvent } from 'react';
import { motion } from 'motion/react';
import { api, ApiFailure } from '@/engine/api';
import { spring, useCalm } from '@/lib/motion';
import { useApp } from '@/state/app';
import { toast } from '@/state/toasts';
import { Button, Icon } from '@/ui';
import { setShell } from './shell';
import { useDialog } from './useDialog';

const PAGE = 'https://www.discogs.com/settings/developers';

/** Connects this browser to Discogs. Needed once: the token stays here and goes nowhere but Discogs. */
export function Setup() {
  const status = useApp((s) => s.status);
  const [value, setValue] = useState(''), [busy, setBusy] = useState(false), [result, setResult] = useState<string | null>(null);
  const calm = useCalm(), ref = useRef<HTMLDivElement>(null);
  const close = () => setShell({ setup: false });
  const dialog = useDialog(ref, close);
  const refused = !!status?.token && status.tokenValid === false, connected = !!status?.token && !refused;

  const connect = async (token: string) => {
    if (busy || !token.trim()) return;
    setBusy(true); setResult(null);
    try { await useApp.getState().connect(token); setValue(''); close(); toast('Connected to Discogs'); }
    catch (e) {
      if (e instanceof ApiFailure && (e.code === 'bad_token' || e.code === 'bad_request')) setResult(e.message);
      else { useApp.setState({ status: await api.status() }); close(); toast('The token is kept, but Discogs could not be asked yet.'); }
    } finally { setBusy(false); }
  };
  const forget = async () => { useApp.setState({ status: await api.disconnect() }); toast('The token is gone from this browser'); };

  return (
    <motion.div className="app-setup" ref={ref} aria-label="Connect Discogs" {...dialog} initial={{ opacity: 0 }} animate={{ opacity: 1 }} exit={{ opacity: 0 }} transition={calm ? { duration: 0.12 } : spring.snap}>
      <div className="app-setup-page">
        <h1>{refused ? 'Discogs did not accept your token' : connected ? 'Connected to Discogs' : 'Connect your Discogs account'}</h1>
        <p className="app-setup-lead">{connected ? 'This browser has a token. You only need this page to change it, or to remove it.' : 'Every record here comes from Discogs, and Discogs wants to know who is asking. You need a free personal token, once per browser.'}</p>
        <ol>
          <li>
            <h2>Get your token</h2>
            <p>Sign in to Discogs, open this page and press “Generate new token”.</p>
            <p><a className="btn" href={PAGE} target="_blank" rel="noreferrer"><Icon name="external" />discogs.com/settings/developers</a></p>
          </li>
          <li>
            <h2>Paste it here</h2>
            <form className="app-token" onSubmit={(e: FormEvent) => { e.preventDefault(); void connect(value); }}>
              <input className="field" type="password" name="discogs-token" data-first aria-label="Discogs token" placeholder="Your token" autoComplete="off" spellCheck={false} value={value} disabled={busy} aria-invalid={!!result}
                onChange={(e) => setValue(e.target.value)} onPaste={(e) => { const t = e.clipboardData.getData('text'); if (t.trim().length > 20) { e.preventDefault(); setValue(t.trim()); void connect(t); } }} />
              <Button kind="main" type="submit" disabled={busy || !value.trim()}>{busy ? 'Checking' : 'Connect'}</Button>
            </form>
            <p>It stays in this browser and is sent to Discogs only. Nobody else who opens this site can use it.</p>
          </li>
        </ol>
        {result && <p className="app-setup-result" role="alert">{result}</p>}
        <div className="app-setup-actions">
          <Button kind="quiet" onClick={close}>{connected ? 'Back' : 'Look around without it'}</Button>
          {status?.token && <Button kind="quiet" onClick={() => void forget()}>Remove the token from this browser</Button>}
        </div>
        {!connected && <p className="app-setup-foot">Without a token the map and your own crates still work.</p>}
      </div>
    </motion.div>
  );
}
