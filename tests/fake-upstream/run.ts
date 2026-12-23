/** npx tsx tests/fake-upstream/run.ts <port> [--fast]   Starts the stand-in alone. Without --fast it keeps the real limits. */
import { startFakeUpstream } from './server';

const fast = process.argv.includes('--fast'), latency = Number(process.argv.find((a) => a.startsWith('--latency='))?.slice(10) ?? 0);
const fake = await startFakeUpstream(Number(process.argv[2] ?? 5100), { latency, ...(fast ? { rateLimit: 100_000, mbGapMs: 0 } : {}) });
console.log(`TEST DATA ONLY. Stand-in for Discogs, MusicBrainz and YouTube on ${fake.url}`);
