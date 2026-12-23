import { spawn } from 'node:child_process';
const run = (a, env = {}) => spawn(process.execPath, a, { stdio: 'inherit', env: { ...process.env, ...env } });
const kids = [run(['--watch', '--import', 'tsx', '--disable-warning=ExperimentalWarning', 'server/index.ts'], { PORT: '4747' }), run(['node_modules/vite/bin/vite.js'])];
for (const s of ['SIGINT', 'SIGTERM']) process.on(s, () => { kids.forEach((k) => k.kill()); process.exit(0); });
