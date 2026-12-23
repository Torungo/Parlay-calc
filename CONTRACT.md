# World Crate: build contract

Read this, `shared/types.ts`, `shared/api.ts`, `shared/countries/types.ts`, `src/props.ts`, `src/state/*`, `src/styles/tokens.css`, `src/ui/*`, `src/lib/*` before writing code.
The user is one music producer on Windows. Full brief: `BRIEF.md`. Real data only: never invent a record, count, name or video.

## Rules for every agent
- Edit ONLY your folders. Need a contract change? Work around it locally and list it in your final report.
- No git commands, no `npm install`, do not touch package.json. Everything needed is installed: react 19, motion (`motion/react`), zustand, express 5, d3-geo, topojson-client, world-atlas, vitest, tsx. Node 22 with `node:sqlite` (synchronous).
- Do not start `npm start`/`npm run dev` on the default ports. Use your own port range (below) and stop only what you started. Several agents work in this directory at once: other folders may be half written, so judge type errors only in your own files (`npx tsc --noEmit | grep '^your/folder'`).
- To look at UI, make a private harness in `/tmp/<letter>/` (own vite root/config that aliases `@` and `@shared` here, own `--cacheDir`), and screenshot with Python Playwright (installed; `chromium.launch()` works). Look at your screenshots and fix what is ugly. Mocks live only in your harness, never in src/ or server/.
- This sandbox cannot reach Discogs, MusicBrainz or YouTube. There is no token. Never claim something was tested live.
- Tests go in your own folder as `*.test.ts(x)`; run them with `npx vitest run <folder>`.
- TypeScript strict, no `any` except at an API parsing edge. Plain CSS per component next to it, class names prefixed by area (`map-`, `crate-`, `rec-`, `pl-`, `play-`, `flt-`, `app-`). Tokens only, no new colors or fonts.
- Animate transform and opacity only, with the springs in `src/lib/motion.ts`; interruptible; honour `useCalm()`.
- UI copy: plain, short, sentence case, no jargon, no exclamation marks, no emoji, no all-caps CSS, no middle-dot or arrow separators.
- Finish with a report under 250 words: what works, what you checked and how, what is not done, contract gaps.

| Agent | Folders | Ports |
| --- | --- | --- |
| A | server/music, tests/fake-upstream, scripts/verify-live.ts | 5100-5119 |
| B | shared/countries (not types.ts, discogs-names.json), src/map | 5120-5139 |
| C | src/crate | 5140-5159 |
| D | server/playlists, src/playlists | 5160-5179 |
| E | src/player, src/filters, src/app | 5180-5199 |

`shared/countries/index.ts` (B) must export: `COUNTRIES: Country[]`, `byId: Record<CountryId, Country>`, `countryForDiscogsName(name, year?): CountryId | null`, `searchCountries(q): Country[]`, `BASELINE: Record<CountryId, number>` (from discogs-names.json). B writes this file FIRST, within minutes, because A and E import it.

## Look: a record shop at night
- Near-black neutral surfaces, cover art brings the color. One accent: `--sticker`, the fluorescent price sticker. It marks the current thing, the primary action, map heat, and the rarity sticker (the Discogs "have" count is literally a price sticker on the sleeve).
- Dela Gothic One for country names, divider tabs and crate names only, large. Instrument Sans for everything else.
- The crate is the signature. Spend boldness there; everything around it stays quiet. No wood grain, glass panels, gradients as decoration, or card grids.
- Divider cards are buff stock (`--card`) with a cut tab.
- Quality floor: 44px touch targets on touch, visible focus, WCAG AA text, works at 390x844 with no sideways scroll, 60fps.

## Layout
- Map fills the window, always mounted. Top strip (`--top-h`): name, filters, country search, crates button. Player bar at the bottom (`--bar-h`) appears once something plays; its video box is always visible, at least 200x200 CSS px, docked bottom-left above the bar.
- `view: crate`: the crate rises over the lower ~72% of the screen, the country stays visible at the top. RecordView opens over it. Esc steps back one level at a time.
- `view: shelf`: all my crates (MiniCrate). `view: playlist`: the same VinylCrate, tinted.
- When the player bar is present, leave room for it (`--dock` CSS variable on :root, set by E: total height reserved at the bottom).

## Keyboard (E owns the listener; ignore while typing in a field)
Space play/pause. Left/Right flip. Enter or Up pulls the record out, Esc or Down puts it back. S save. D dig. Ctrl+K country search. C is not used.

## Facts checked against the live services on 23 Dec 2026
**Discogs**
- Every API call now needs a token (401 "You must authenticate to access this resource."). Header `Authorization: Discogs token=...` plus a unique User-Agent.
- 60 requests/minute, moving 60s window. Headers `X-Discogs-Ratelimit`, `-Used`, `-Remaining`. 429 when exceeded.
- `/database/search?type=release&country=&genre=&style=&year=1970-1979&per_page=100&page=&sort=have&sort_order=asc|desc`. Docs list sort: score, title, have, want, hot, date_added, date_changed, year. Results: id, title ("Artist - Title"), country, year (string), genre[], style[], format[], label[], catno, thumb, cover_image, uri, master_id, community {have, want}. Pages stop at the 10,000th result (404 after that); `pagination.items` is the full count.
- UNKNOWN: whether `country=` is exact or a word match (does `Guinea` also return `Equatorial Guinea`? `Sudan`/`Southern Sudan`, `Samoa`/`American Samoa`, `Rhodesia`/`Southern Rhodesia`, `Vietnam`/`South Vietnam`). So always filter returned cards by exact country text, and set `totalExact: false` when a page contained others.
- UNKNOWN: whether `sort=have` and a year range work as documented with a personal token. Detect at runtime and fall back (random pages plus choosing by have; year by year).
- `/releases/{id}`: tracklist[] {position, type_ ("track"|"heading"|"index" with sub_tracks), title, duration, artists?, extraartists?}, extraartists[], labels[], images[] {type, uri, uri150, width, height}, videos[] {uri, title, duration, embed}, community {have, want, rating}, formats[] {name, qty, text, descriptions}, year, country, notes, uri, artists[] {name, anv, join, id}. Placeholder images contain `spacer.gif`. Image URLs are signed: use as is.
- `shared/countries/discogs-names.json` is Discogs' own complete list of country names with totals, captured from its site. Micronesia has none. Real totals for the test searches: Panama/Latin/1970s 1,684; Ethiopia/Jazz/1970s 184; Japan/Funk / Soul/1980s 18,164 (style Funk 3,674); Brazil/any/1960s 12,989; Tuvalu 1.

**MusicBrainz**
- 1 request/second, proper User-Agent, `fmt=json`. It really does shed load: 503 with `retry-after`, and 504 with an HTML body. Retry with backoff, never parse blindly.
- `/ws/2/artist?query=country:PA AND tag:latin&limit=100&offset=` works, also `country:XK` for Kosovo. Returns {count, artists[] {id, name, "sort-name", country, tags[], aliases[], score}}. Panama 360, Ethiopia 357, Kosovo 150.
- Names can be in the local script (Ethiopia returns "ሙላቱ አስታጥቄ" for Mulatu Astatke). So match through `/ws/2/artist/{mbid}?inc=url-rels`: relations[] {type: "discogs", url: {resource: "https://www.discogs.com/artist/90559"}}. Fall back to a Latin-script alias only when there is no link.
