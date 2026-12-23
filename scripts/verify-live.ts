/**
 * npm run verify            check everything with your real token (several minutes, because Discogs allows 60 requests a minute)
 * npm run verify -- --quick only the names most likely to go wrong (about a minute)
 *
 * Uses the same code as the app, asks the live services, and never prints the token.
 */
import { byId, COUNTRIES, DISCOGS_DATE, DISCOGS_TOTALS } from '../shared/countries';
import { DEFAULT_FILTERS, type Crate, type Filters } from '../shared/types';
import { newCtx, saveMeta } from '../server/music/cache';
import { digReleased } from '../server/music/dig';
import { parseRelease } from '../server/music/discogs';
import { getImage } from '../server/music/images';
import { INTERACTIVE } from '../server/music/queue';
import { inYear, matches, type Query } from '../server/music/sample';
import { ordered, searchPage } from '../server/music/search';
import { discogs, discogsQueue, musicbrainz, recheck } from '../server/music/upstream';

const quick = process.argv.includes('--quick');
const live = () => ({ ...newCtx(INTERACTIVE), fresh: true }); // skip the cache: this is about what the services say today
const n = (x: number) => x.toLocaleString('en');
type Row = { ok: boolean | null; what: string; detail: string };
const rows: Row[] = [];
const say = (ok: boolean | null, what: string, detail: string) => { rows.push({ ok, what, detail }); console.log(`${ok === null ? 'NOTE' : ok ? 'PASS' : 'FAIL'}  ${what.padEnd(34)} ${detail}`); };
const attempt = async (what: string, fn: () => Promise<void>) => { try { await fn(); } catch (e) { say(false, what, (e as Error).message); } };
const q = (country: string, more: Partial<Query> = {}): Query => ({ country, genre: null, style: null, year: null, ...more });

function finish(): never {
  const bad = rows.filter((r) => r.ok === false);
  console.log(`\n${rows.filter((r) => r.ok).length} passed, ${bad.length} failed, ${rows.filter((r) => r.ok === null).length} notes.`);
  if (bad.length) { console.log('\nWhat failed:'); for (const r of bad) console.log(`  ${r.what}: ${r.detail}`); }
  process.exit(bad.length ? 1 : 0);
}

console.log('Checking World Crate against the live services.\n');
const s = await recheck();
if (!s.token || s.tokenValid !== true) {
  say(false, 'Discogs token', s.discogs.error ?? 'Discogs did not confirm the token.');
  console.log('\nNothing else can be checked until the token works.');
  finish();
}
say(true, 'Discogs token', `accepted, limit ${s.discogs.limit} requests a minute`);

await attempt('Year ranges', async () => {
  const p = await searchPage(q('UK', { year: '1970-1979' }), 1, null, live()), inside = p.cards.filter((c) => inYear(c.year, '1970-1979')).length, works = p.cards.length > 0 && inside / p.cards.length >= 0.9;
  saveMeta('year-range', works);
  say(works ? true : null, 'Year ranges (1970-1979)', works ? `work: ${n(p.items ?? 0)} UK records, ${inside} of ${p.cards.length} on the first page are inside` : 'do not work, so the app asks year by year instead');
});
await attempt('Sort by owners', async () => {
  const query = q('Panama'), up = await searchPage(query, 1, 'have:asc', live()), down = await searchPage(query, 1, 'have:desc', live());
  const lo = up.cards[0]?.rarity.have, hi = down.cards[0]?.rarity.have, works = ordered(down.cards, false) === true && ordered(up.cards, true) !== false && (lo ?? 0) < (hi ?? 0);
  saveMeta('sort-have', works);
  say(works ? true : null, 'Sorting by owners (sort=have)', works ? `works: Panama runs from ${lo} to ${n(hi ?? 0)} owners` : 'does not work, so the rarity slider picks from random pages instead');
});

// ---------- Country names ----------
const mapped = [...new Set(COUNTRIES.flatMap((c) => [...c.discogs, ...c.historical.map((h) => h.name)]))];
const words = (s: string) => s.toLowerCase().split(/[^\p{L}]+/u).filter(Boolean);
/** Names hidden inside other names ("Guinea" in "Equatorial Guinea") or with punctuation that a search could trip over. */
const risky = mapped.filter((m) => /[^\p{L} ]/u.test(m) || Object.keys(DISCOGS_TOTALS).some((o) => o !== m && !/&/.test(o) && words(m).every((w) => words(o).includes(w))));
const names = quick ? risky : mapped;
console.log(`\nChecking ${names.length} Discogs country names, about ${Math.ceil(names.length / discogsQueue.capacity)} minute(s)...`);
let done = 0, near = 0, wrong = 0;
await Promise.all(names.map(async (name) => {
  try {
    const p = await searchPage(q(name), 1, null, live()), exact = p.cards.filter((c) => c.country === name).length, was = DISCOGS_TOTALS[name] ?? 0;
    const others = [...new Set(p.cards.filter((c) => c.country !== name).map((c) => c.country))];
    done++;
    if (process.stdout.isTTY) process.stdout.write(`  ${done} of ${names.length}\r`);
    if (!exact) { wrong++; say(false, name, `no record with exactly this country text (${n(p.items ?? 0)} results${others.length ? `, such as ${others.slice(0, 3).join(', ')}` : ''})`); }
    else if (others.length) { near++; say(null, name, `also returns ${others.slice(0, 4).join(', ')}. The app filters those out and says "about"`); }
    else if (Math.abs((p.items ?? 0) - was) > Math.max(5, was * 0.25)) say(null, name, `${n(p.items ?? 0)} records, ${n(was)} on ${DISCOGS_DATE}`);
  } catch (e) { wrong++; say(false, name, (e as Error).message); }
}));
say(wrong === 0, 'Country names', `${names.length - wrong} of ${names.length} exist on Discogs exactly as spelled`);
say(near === 0 ? true : null, 'Country search is exact', near === 0 ? 'yes, no search returned another country' : `no, ${near} name(s) also return others`);

// ---------- The five searches, through the app's own dig ----------
console.log('\nThe five test searches:');
const tests: [string, Partial<Filters>, number][] = [['PA', { genre: 'Latin', decade: 1970 }, 1684], ['ET', { genre: 'Jazz', decade: 1970 }, 184], ['JP', { genre: 'Funk / Soul', style: 'Funk', decade: 1980 }, 3674], ['BR', { decade: 1960 }, 12989], ['TV', {}, 1]];
const crates: Crate[] = [];
for (const [id, f, expected] of tests) {
  const c = byId[id], label = [c.name, f.style ?? f.genre ?? 'any genre', f.decade ? `${f.decade}s` : 'any decade'].join(', ');
  await attempt(label, async () => {
    const ctx = live(), filters = { ...DEFAULT_FILTERS, ...f }, crate = await digReleased(c, filters, Math.floor(Math.random() * 2 ** 31), ctx), allowed = new Set(crate.searched.map((x) => x.name));
    crates.push(crate);
    const fits = crate.cards.every((r) => [...allowed].some((name) => matches({ ...r, masterId: null, rawArtist: '' }, { country: name, genre: filters.genre, style: filters.style, year: filters.decade === null ? null : `${filters.decade}-${filters.decade + 9}` })));
    const total = crate.total ?? 0, close = Math.abs(total - expected) <= Math.max(3, expected * 0.2);
    say(crate.cards.length > 0 && fits ? (close ? true : null) : false, label, `${crate.cards.length} records in the crate, ${crate.totalExact ? '' : 'about '}${n(total)} in total (${n(expected)} on ${DISCOGS_DATE}), ${ctx.network} requests${fits ? '' : ', SOME DO NOT FIT THE FILTERS'}`);
  });
}

// ---------- One record, one cover, MusicBrainz ----------
console.log('');
const card = crates.flatMap((c) => c.cards).find((c) => c.cover && c.rarity.have > 20) ?? crates.flatMap((c) => c.cards)[0];
if (card) {
  await attempt('Open a record', async () => {
    const d = parseRelease(await discogs(`/releases/${card.id}`, {}, live()), []);
    say(d !== null && d.tracks.length > 0, 'Open a record', d ? `${d.artist}, ${d.title}: ${d.tracks.length} tracks, ${d.videos.length} videos, ${Object.keys(d.trackVideos).length} matched to a track` : 'could not be read');
  });
  const url = card.cover && new URL(card.cover, 'http://localhost').searchParams.get('u');
  if (url) await attempt('Load a cover', async () => { const pic = await getImage(url); say(true, 'Load a cover', `${pic.type}, ${n(Math.round(pic.bytes.length / 1024))} KB`); });
}
await attempt('MusicBrainz', async () => {
  const found: string[] = [];
  for (const [id, name] of [['PA', 'Panama'], ['ET', 'Ethiopia'], ['XK', 'Kosovo']]) {
    const r = (await musicbrainz('/ws/2/artist', { query: `country:${id}`, limit: '1' }, live())) as { count?: number };
    if (!r.count) throw new Error(`No artists from ${name}.`);
    found.push(`${name} ${n(r.count)}`);
  }
  say(true, 'MusicBrainz artists', found.join(', '));
});
finish();
