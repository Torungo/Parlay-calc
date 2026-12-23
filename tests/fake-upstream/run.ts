/** npx tsx tests/fake-upstream/run.ts <port>   Starts only the stand-in and prints the environment for the real server. */
import { startFakeUpstream } from './server';

const fake = await startFakeUpstream(Number(process.argv[2] ?? 5100));
console.log(`Fake upstream on ${fake.url}. Start the real server with:\n`);
console.log(Object.entries(fake.env).map(([k, v]) => `${k}=${v}`).join(' \\\n'), '\\\nWORLD_CRATE_DATA=<a temporary folder> PORT=<port> npx tsx server/index.ts');
