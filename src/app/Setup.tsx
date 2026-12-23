import { useRef, useState } from 'react';
import { motion } from 'motion/react';
import { spring, useCalm } from '@/lib/motion';
import { useApp } from '@/state/app';
import { toast } from '@/state/toasts';
import { Button, Icon } from '@/ui';
import { setShell } from './shell';
import { useDialog } from './useDialog';

const PAGE = 'https://www.discogs.com/settings/developers';
const COPY = 'copy .env.example .env';

/** How to give the server its Discogs token. The token never passes through the browser, so there is no field for it. */
export function Setup() {
  const status = useApp((s) => s.status);
  const [busy, setBusy] = useState(false);
  const [result, setResult] = useState<string | null>(null);
  const calm = useCalm();
  const ref = useRef<HTMLDivElement>(null);
  const close = () => setShell({ setup: false });
  const dialog = useDialog(ref, close);
  const refused = !!status?.token && status.tokenValid === false;

  const check = async () => {
    setBusy(true); setResult(null);
    await useApp.getState().recheck();
    setBusy(false);
    const { status: s, crateError } = useApp.getState();
    if (crateError?.code === 'server_down' || !s) setResult('World Crate is not answering. Is the window that opened with npm start still there?');
    else if (!s.token) setResult('There is still no token in .env. Check that the file is saved and that its name is exactly .env');
    else if (s.tokenValid === false) setResult('Discogs did not accept this token. Copy it again, or make a new one.');
    else { close(); toast(s.tokenValid ? 'Connected to Discogs' : 'Token found. Discogs could not be asked yet.'); }
  };
  const copy = async () => { try { await navigator.clipboard.writeText(COPY); toast('Copied'); } catch { toast('Select the line and copy it by hand.'); } };

  return (
    <motion.div className="app-setup" ref={ref} aria-label="Connect Discogs" {...dialog} initial={{ opacity: 0 }} animate={{ opacity: 1 }} exit={{ opacity: 0 }} transition={calm ? { duration: 0.12 } : spring.snap}>
      <div className="app-setup-page">
        <h1>{refused ? 'Discogs did not accept your token' : 'Connect your Discogs account'}</h1>
        <p className="app-setup-lead">Every record here comes from Discogs, and Discogs wants to know who is asking. You need a free personal token. It stays in a file on this computer.</p>
        <ol>
          <li>
            <h2>Make the file</h2>
            <p>Open the World Crate folder, the one with <code>start.bat</code> in it. Click the address bar, type <code>cmd</code>, press Enter, then run this line:</p>
            <p className="app-copy"><code>{COPY}</code><Button icon="copy" onClick={copy}>Copy</Button></p>
          </li>
          <li>
            <h2>Get your token</h2>
            <p>Sign in to Discogs, open its developer page and press “Generate new token”.</p>
            <p><a className="btn" href={PAGE} target="_blank" rel="noreferrer"><Icon name="external" />Open discogs.com/settings/developers</a></p>
          </li>
          <li>
            <h2>Paste it into the file</h2>
            <p>Open <code>.env</code> with Notepad. Paste the token right after <code>DISCOGS_TOKEN=</code> without spaces, and save.</p>
          </li>
        </ol>
        {result && <p className="app-setup-result" role="alert">{result}</p>}
        <div className="app-setup-actions">
          <Button kind="main" data-first onClick={check} disabled={busy}>{busy ? 'Checking' : 'Check again'}</Button>
          <Button kind="quiet" onClick={close}>Look around without it</Button>
        </div>
        <p className="app-setup-foot">Without a token the map and your own crates still work.</p>
      </div>
    </motion.div>
  );
}
