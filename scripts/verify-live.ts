/**
 * npm run verify            check everything with your real token (several minutes, because Discogs allows 60 requests a minute)
 * npm run verify -- --quick only the country names most likely to go wrong (two or three minutes)
 *
 * Looks at what Discogs and MusicBrainz really answer, before any of the app's own filtering, then runs the app's digs on top.
 * It never prints the token.
 */
import { byId, COUNTRIES, DISCOGS_DATE, DISCOGS_TOTALS } from '../shared/countries';
import { DEFAULT_FILTERS, type Crate, type Filters } from '../shared/types';
import { discogsLink } from '../server/music/artists';
import { newCtx } from '../server/music/cache';
import { digReleased } from '../server/music/dig';
import { cleanName, parseRelease } from '../server/music/discogs';
import { getImage } from '../server/music/images';
import { INTERACTIVE } from '../server/music/queue';
import { contained, countryExact, rangeWorks } from '../server/music/search';
import { discogs, discogsQueue, musicbrainz, recheck } from '../server/music/upstream';

const quick = process.argv.includes('--quick');
const live = () => ({ ...newCtx(INTERACTIVE), fresh: true }); // skip the cache: this is about what the services say today
const n = (x: number) => x.toLocaleString('en');
type Row = { ok: boolean | null; what: string; detail: string; means: string };
const rows: Row[] = [];
/** `means` = what it means for you, shown when it did not pass. */
const say = (ok: boolean | null, what: string, detail: string, means: string) => {
  rows.push({ ok, what, detail, means });
  console.log(`${ok === null ? 'NOTE' : ok ? 'PASS' : 'FAIL'}  ${what.padEnd(36)} ${detail}`);
  if (!ok) console.log(`      ${means}`);
};
const attempt = async (what: string, means: string, fn: () => Promise<void>) => { try { await fn(); } catch (e) { say(false, what, (e as Error).message, means); } };

/** The raw answer: only what is needed, nothing dropped. */
type Raw = { items: number; country: string[]; year: (number | null)[]; genre: string[][]; title: string[]; have: (number | null)[]; id: number[] };
async function search(params: Record<string, string>): Promise<Raw> {
  const o = (await discogs('/database/search', { type: 'release', per_page: '100', page: '1', ...params }, live())) as { pagination?: { items?: number }; results?: Record<string, unknown>[] };
  const r = o.results ?? [];
  return {
    items: Number(o.pagination?.items ?? 0), id: r.map((x) => Number(x.id)), country: r.map((x) => String(x.country ?? '')), year: r.map((x) => (x.year ? Number(x.year) : null)), genre: r.map((x) => (Array.isArray(x.genre) ? x.genre.map(String) : [])), title: r.map((x) => String(x.title ?? '')),
    have: r.map((x) => { const h = (x.community as { have?: unknown } | undefined)?.have; return typeof h === 'number' ? h : null; }),
  };
}

async function main(): Promise<void> {
  console.log('Checking World Crate against the live services.');
  console.log('Close the app first. It shares the same 60 requests a minute, so both would wait for each other.\n');
  const s = await recheck();
  if (!s.token || s.tokenValid !== true) {
    say(false, 'Discogs token', s.discogs.error ?? 'Discogs did not confirm the token.', 'No records can load until this works. Nothing else was checked.');
    return;
  }
  say(true, 'Discogs token', `accepted, limit ${s.discogs.limit} requests a minute`, '');

  // ---------- How searching behaves ----------
  await attempt('Decade searches', 'The app cannot tell how to ask for a decade.', async () => {
    const uk = { country: 'UK' }, [range, all, first, last] = await Promise.all([search({ ...uk, year: '1970-1979' }), search(uk), search({ ...uk, year: '1970' }), search({ ...uk, year: '1979' })]);
    const outside = range.year.filter((y) => y === null || y < 1970 || y > 1979).length, distinct = new Set(range.year).size, spans = range.items >= first.items + last.items && range.items < all.items;
    const raw = range.year.length >= 20 && outside === 0 && spans, app = await rangeWorks(live());
    say(raw && app ? true : raw === app ? null : false, 'Decade searches (1970-1979)', `UK: ${n(range.items)} in the decade, ${n(all.items)} in all, ${n(first.items)} in 1970, ${n(last.items)} in 1979. First page: ${distinct} different years, ${outside} outside`,
      raw === app ? 'Discogs does not understand year ranges, so the app adds up single years. Digs with a decade are slower the first time, but still right.' : 'The app misjudged how Discogs reads year ranges, so totals for a decade may be wrong.');
  });
  await attempt('Single year searches', 'Large searches cannot be split, so you would only see part of them.', async () => {
    const r = await search({ country: 'Brazil', year: '1969' }), wrong = r.year.filter((y) => y !== 1969).length;
    say(r.items > 0 && wrong === 0, 'Single year searches', `Brazil 1969: ${n(r.items)} records, ${wrong} of ${r.year.length} on the page from another year`, 'Large searches cannot be split by year, so digs in big countries would miss most records.');
  });
  await attempt('Sorting by owners', 'The rarity slider falls back to random pages.', async () => {
    const [up, down] = await Promise.all(['asc', 'desc'].map((sort_order) => search({ country: 'Panama', sort: 'have', sort_order }))), nums = (h: (number | null)[]) => h.filter((x): x is number => x !== null);
    const falls = nums(down.have).every((h, i, a) => i === 0 || h <= a[i - 1]), rises = nums(up.have).every((h, i, a) => i === 0 || h >= a[i - 1]), lo = nums(up.have)[0] ?? 0, hi = nums(down.have)[0] ?? 0;
    say(falls && rises && hi > lo ? true : null, 'Sorting by owners (sort=have)', `Panama from ${n(lo)} to ${n(hi)} owners, ${falls && rises ? 'in order' : 'not in order'}`, 'The rarity slider still works, but picks from random pages, so the extremes are less extreme.');
    const silent = [...up.have, ...down.have].filter((h) => h === null).length;
    say(silent === 0 ? true : null, 'Owner counts', `${silent} of ${up.have.length + down.have.length} results came without one`, 'Those records show that the number of owners is unknown.');
  });
  await attempt('Genres with a comma', 'That genre may show too few or wrong records.', async () => {
    const g = 'Folk, World, & Country', r = await search({ country: 'Ethiopia', genre: g }), all = await search({ country: 'Ethiopia' }), wrong = r.genre.filter((x) => !x.includes(g)).length;
    say(r.items > 0 && r.items < all.items && wrong === 0, 'Genre "Folk, World, & Country"', `Ethiopia: ${n(r.items)} of ${n(all.items)} records, ${wrong} of ${r.genre.length} without that genre`, 'Digs in this genre leave out the wrong records, but the total shown can be too high or the crate too thin.');
  });
  await attempt('Results after 10,000', 'The app may ask for pages that do not exist.', async () => {
    const last = await search({ country: 'Japan', page: '100' }), next = await search({ country: 'Japan', page: '101' }).then((r) => (r.title.length ? 'also has records' : 'is empty'), () => 'is refused');
    say(last.title.length === 100 && next !== 'also has records' ? true : last.title.length ? null : false, 'Page 100 and page 101', `page 100 has ${last.title.length} records, page 101 ${next}`, last.title.length ? 'Discogs now shows more than 10,000 results. Nothing breaks, the app just does not use the rest.' : 'Fewer pages can be reached than expected, so big digs fail or repeat themselves.');
  });

  // ---------- MusicBrainz ----------
  await attempt('MusicBrainz artists', '"Artists from here" does not work right now. "Released here" is not affected.', async () => {
    const found: string[] = [];
    for (const [id, name] of [['PA', 'Panama'], ['ET', 'Ethiopia'], ['XK', 'Kosovo']]) {
      const r = (await musicbrainz('/ws/2/artist', { query: `country:${id}`, limit: '1' }, live())) as { count?: number };
      if (!r.count) throw new Error(`No artists from ${name}.`);
      found.push(`${name} ${n(r.count)}`);
    }
    say(true, 'MusicBrainz artists', found.join(', '), '');
  });
  await attempt('MusicBrainz to Discogs', '"Artists from here" cannot tell which Discogs artist is meant, so it stays empty.', async () => {
    const r = (await musicbrainz('/ws/2/artist', { query: 'country:ET', limit: '8' }, live())) as { artists?: { id: string }[] };
    let linked = 0, first: number | null = null; const looked = r.artists ?? [];
    for (const a of looked) { const id = discogsLink(await musicbrainz(`/ws/2/artist/${a.id}`, { inc: 'url-rels' }, live())); if (id) { linked++; first ??= id; } }
    if (first === null) return say(false, 'MusicBrainz to Discogs link', `none of ${looked.length} Ethiopian artists has a link`, '"Artists from here" skips artists without a link, so crates there would be nearly empty.');
    const who = (await discogs(`/artists/${first}`, {}, live())) as { name?: string }, disc = (await discogs(`/artists/${first}/releases`, { per_page: '100' }, live())) as { releases?: { role?: string }[] };
    say(!!who.name && (disc.releases ?? []).some((x) => x.role === 'Main'), 'MusicBrainz to Discogs link', `${linked} of ${looked.length} Ethiopian artists have one. ${who.name}: ${disc.releases?.length ?? 0} entries in the discography`, 'Joint records cannot be checked by id, so "Artists from here" leaves them out.');
    if (!who.name) return;
    const name = cleanName(who.name), made = await search({ artist: name }), hit = made.title.filter((t) => t.toLowerCase().includes(name.toLowerCase())).length;
    say(made.items === 0 ? false : hit > 0 ? true : null, 'Search by artist (artist=)', `${name}: ${n(made.items)} records, ${hit} of ${made.title.length} on the page name them`, made.items ? 'Discogs credits them under other names, or reads the search differently. "Artists from here" may be thin.' : '"Artists from here" finds few or no records.');
  });

  // ---------- Country names ----------
  const mapped = [...new Set(COUNTRIES.flatMap((c) => [...c.discogs, ...c.historical.map((h) => h.name)]))];
  const names = quick ? mapped.filter((m) => /[^\p{L} ]/u.test(m) || (contained(m) && (DISCOGS_TOTALS[m] ?? 0) < 20_000)) : mapped;
  const exactApp = await countryExact(live());
  console.log(`\nChecking ${names.length} Discogs country names, about ${Math.ceil(names.length / discogsQueue.capacity)} minute(s)...`);
  let done = 0, near = 0, wrong = 0;
  await Promise.all(names.map((name) => attempt(name, `Records filed under ${name} do not show up.`, async () => {
    try {
      const r = await search({ country: name }), exact = r.country.filter((c) => c === name).length, others = [...new Set(r.country.filter((c) => c !== name))], was = DISCOGS_TOTALS[name] ?? 0;
      if (process.stdout.isTTY) process.stdout.write(`  ${++done} of ${names.length}\r`);
      if (!exact) { wrong++; say(false, name, `no record with exactly this country text (${n(r.items)} results${others.length ? `, such as ${others.slice(0, 3).join(', ')}` : ''})`, `Records filed under ${name} do not show up.`); }
      else if (others.length) { near++; say(null, name, `also returns ${others.slice(0, 4).join(', ')}`, 'The app leaves those out and says "about" with the total.'); }
      else if (Math.abs(r.items - was) > Math.max(5, was * 0.25)) say(null, name, `${n(r.items)} records, ${n(was)} on ${DISCOGS_DATE}`, 'The map without filters shows the older number.');
    } catch (e) { wrong++; throw e; }
  })));
  say(wrong === 0, 'Country names', `${names.length - wrong} of ${names.length} exist on Discogs exactly as spelled`, 'The countries listed above are missing some or all of their records.');
  say(near === 0 && exactApp ? true : near > 0 && exactApp ? false : null, 'Country search is exact', near === 0 ? 'no search returned another country' : `${near} name(s) also return others`,
    near > 0 && exactApp ? 'The app believes country search is exact but it is not, so some totals are too high.' : 'Totals for names inside other names, such as Guinea, are shown as "about".');
  await attempt('Countries without records', 'The app would hide records that do exist.', async () => {
    const bad: string[] = [];
    for (const name of ['Burundi', 'Micronesia', 'Micronesia, Federated States of']) { const r = await search({ country: name }); if (r.items) bad.push(`${name} ${n(r.items)}, filed as ${[...new Set(r.country)].slice(0, 3).join(', ')}`); }
    say(!bad.length, 'Burundi and Micronesia are empty', bad.length ? bad.join('; ') : 'Discogs has no records under either name', 'Discogs does have records there now, but the app still says there are none.');
  });

  // ---------- The five searches, through the app's own dig, checked against raw answers ----------
  console.log('\nThe five test searches:');
  const tests: [string, Partial<Filters>, number][] = [['PA', { genre: 'Latin', decade: 1970 }, 1684], ['ET', { genre: 'Jazz', decade: 1970 }, 184], ['JP', { genre: 'Funk / Soul', style: 'Funk', decade: 1980 }, 3674], ['BR', { decade: 1960 }, 12989], ['TV', {}, 1]];
  const crates: Crate[] = [];
  for (const [id, f, expected] of tests) {
    const c = byId[id], label = [c.name, f.style ?? f.genre ?? 'any genre', f.decade ? `${f.decade}s` : 'any decade'].join(', ');
    await attempt(label, 'This dig does not work.', async () => {
      const ctx = live(), crate = await digReleased(c, { ...DEFAULT_FILTERS, ...f }, Math.floor(Math.random() * 2 ** 31), ctx);
      crates.push(crate);
      // Open one record from the crate and compare its own page with the filters.
      const one = crate.cards[0] && (await discogs(`/releases/${crate.cards[0].id}`, {}, live())) as { country?: string; year?: number; genres?: string[]; styles?: string[] } | undefined;
      const fits = !!one && crate.searched.some((x) => x.name === one.country) && (!f.genre || !!one.genres?.includes(f.genre)) && (!f.style || !!one.styles?.includes(f.style)) && (!f.decade || (one.year! >= f.decade && one.year! <= f.decade + 9));
      const total = crate.total ?? 0, close = Math.abs(total - expected) <= Math.max(3, expected * 0.2);
      say(!crate.cards.length || !fits ? false : close ? true : null, label, `${crate.cards.length} records in the crate, ${crate.totalExact ? '' : 'about '}${n(total)} in total (${n(expected)} on ${DISCOGS_DATE}), ${ctx.network} requests`,
        !crate.cards.length ? 'This dig comes back empty although records exist.' : !fits ? 'A record in the crate does not match the filters on its own Discogs page.' : 'The total is far from the last known one. Discogs may have changed, or a filter is read differently.');
    });
  }

  // ---------- One record, one cover ----------
  console.log('');
  const card = crates.flatMap((c) => c.cards).find((c) => c.cover && (c.rarity.have ?? 0) > 20) ?? crates.flatMap((c) => c.cards)[0];
  if (card) {
    await attempt('Open a record', 'Records cannot be opened.', async () => {
      const d = parseRelease(await discogs(`/releases/${card.id}`, {}, live()), []);
      say(d !== null && d.tracks.length > 0, 'Open a record', d ? `${d.artist}, ${d.title}: ${d.tracks.length} tracks, ${d.videos.length} videos, ${Object.keys(d.trackVideos).length} matched` : 'could not be read', 'Records open without a tracklist.');
    });
    const url = card.cover && new URL(card.cover, 'http://localhost').searchParams.get('u');
    if (url) await attempt('Load a cover', 'Sleeves show no artwork.', async () => { const pic = await getImage(url); say(true, 'Load a cover', `${pic.type}, ${n(Math.round(pic.bytes.length / 1024))} KB`, ''); });
  }
}

await main().catch((e: unknown) => say(false, 'The check itself', (e as Error).message, 'The check stopped early, so the rest is unknown.'));
const bad = rows.filter((r) => r.ok === false);
console.log(`\n${rows.filter((r) => r.ok).length} passed, ${bad.length} failed, ${rows.filter((r) => r.ok === null).length} notes.`);
if (bad.length) { console.log('\nWhat failed, and what it means for you:'); for (const r of bad) console.log(`  ${r.what}: ${r.means}`); }
// No process.exit here: on Windows it can crash Node while a connection is still closing. The script ends by itself.
process.exitCode = bad.length ? 1 : 0;
