// One command: build when needed, start the server, open the browser.
import { execFileSync, fork, spawn } from 'node:child_process';
import { existsSync, readdirSync, statSync } from 'node:fs';
import { createServer } from 'node:net';
import { join } from 'node:path';

const [maj, min] = process.versions.node.split('.').map(Number);
if (maj < 22 || (maj === 22 && min < 13)) { console.error(`Node 22.13 or newer is needed. You have ${process.versions.node}. Get it from https://nodejs.org`); process.exit(1); }
const newest = (d) => existsSync(d) ? (statSync(d).isDirectory() ? Math.max(0, ...readdirSync(d).map((f) => newest(join(d, f)))) : statSync(d).mtimeMs) : 0;
const built = existsSync('dist/index.html') ? statSync('dist/index.html').mtimeMs : 0;
if (Math.max(newest('src'), newest('shared'), newest('index.html'), newest('package.json')) > built) {
  console.log('Building (first run or files changed)...');
  execFileSync(process.execPath, ['node_modules/vite/bin/vite.js', 'build', '--logLevel', 'warn'], { stdio: 'inherit' });
}
const free = (p) => new Promise((r) => { const s = createServer().once('error', () => r(false)).once('listening', () => s.close(() => r(true))); s.listen(p, 'localhost'); });
let port = Number(process.env.PORT ?? 4747);
while (!(await free(port)) && port < 4760) port++;
const child = fork('server/index.ts', { execArgv: ['--import', 'tsx', '--disable-warning=ExperimentalWarning'], env: { ...process.env, PORT: String(port) } });
child.on('message', (m) => {
  if (!m?.ready || process.env.NO_OPEN) return;
  const url = `http://localhost:${m.ready}`;
  const [c, a] = process.platform === 'win32' ? ['cmd', ['/c', 'start', '', url]] : process.platform === 'darwin' ? ['open', [url]] : ['xdg-open', [url]];
  spawn(c, a, { stdio: 'ignore', detached: true }).on('error', () => {}).unref();
  console.log('Close this window or press Ctrl+C to stop.');
});
child.on('exit', (c) => process.exit(c ?? 0));
for (const s of ['SIGINT', 'SIGTERM']) process.on(s, () => child.kill(s));
