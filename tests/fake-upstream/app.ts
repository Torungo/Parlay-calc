/**
 * The real server (and dist/, if built) against the stand-in, with throwaway data.
 *
 *   npx tsx tests/fake-upstream/app.ts <port> [options]
 *     --data=<folder>    keep the database there, to test a restart (default: a new temporary folder, removed on exit)
 *     --latency=<ms>     delay every upstream answer (default 120)
 *     --fast             no 60 a minute and 1 a second limits. Leave it off to feel the real pace.
 *     --strict           year ranges, sorting by owners and exact country names all misbehave
 *     --no-token         as if .env were empty
 *     --bad-token        a token Discogs refuses
 *     --offline          start with everything unreachable
 *
 * It prints the control address. While it runs, for example:
 *   curl -X POST <control>/__control -d '{"offline":true}'       {"offline":false}, {"fail429":2}, {"sortWorks":false} ...
 *   curl <control>/__stats
 * For live styling with Vite, point a dev server's /api proxy at this port.
 */
import { mkdtempSync, rmSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { startFakeUpstream, STRICT } from './server';

const args = process.argv.slice(2), has = (f: string) => args.includes(`--${f}`), value = (f: string) => args.find((a) => a.startsWith(`--${f}=`))?.slice(f.length + 3);
const port = args.find((a) => /^\d+$/.test(a)) ?? '5101', keep = value('data'), data = keep ?? mkdtempSync(join(tmpdir(), 'world-crate-'));
const fake = await startFakeUpstream(0, { latency: Number(value('latency') ?? 120), offline: has('offline'), ...(has('strict') ? STRICT : {}), ...(has('fast') ? { rateLimit: 100_000 } : {}) });
Object.assign(process.env, fake.env, { PORT: port, WORLD_CRATE_DATA: data }, has('fast') ? { WORLD_CRATE_TEST_RATE: '100000', WORLD_CRATE_TEST_MB_GAP: '20' } : {});
if (has('no-token')) delete process.env.DISCOGS_TOKEN;
if (has('bad-token')) process.env.DISCOGS_TOKEN = 'bad-token';
if (!keep) process.on('exit', () => { try { rmSync(data, { recursive: true, force: true }); } catch { /* still open on Windows */ } });
for (const s of ['SIGINT', 'SIGTERM'] as const) process.on(s, () => process.exit(0));
console.log(`TEST DATA ONLY. Control: ${fake.url}   Data: ${data}`);
await import('../../server/index');
