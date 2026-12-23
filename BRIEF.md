Build me a finished personal website for digging through the world's music by country, genre and decade. I'm a music producer and will use it to find samples and songs. I'm the only user: it runs locally on my Windows PC, with no accounts, analytics or deployment. Don't stop to ask questions. Make good decisions and tell me about them at the end.

## Core experience
1. A full-screen world map. I pick a genre, style and decade, then click a country or jump to one with a search box (Ctrl+K).
2. The map flies to that country and a vinyl crate rises up, filled with real records matching my filters.
3. I flip through the crate, pull out a record, play it, and save the record or one track to a playlist.

## Stack
- Vite, React, TypeScript, Motion for animation, d3-geo for the map.
- A small Node server that proxies the APIs, keeps my token off the frontend, and stores the cache and playlists in SQLite.
- One command, `npm start`, launches everything on localhost and opens the browser.

## Data: real records only, never invented
- Discogs API is the main source. Read DISCOGS_TOKEN from .env, and never print or commit it. Search by country, genre, style and year. There is no decade filter, so send a range such as year=1970-1979.
- Load the full release when I open a record: tracklist, credits, label, images and linked YouTube videos.
- Queue every request, stay under 60 per minute, read the rate-limit headers, back off on 429, and cache to disk so repeat visits are instant.
- Discogs "country" means where a record was released, not where the artist is from. Label it that way. Use MusicBrainz (1 request per second, proper User-Agent) to find artists from the country, then look those artists up on Discogs. Give me a toggle: "Released here" / "Artists from here".
- Include all 193 UN members plus Vatican City, Palestine, Kosovo and Taiwan: 197 total. Write a test that checks every one is on the map, searchable and clickable. Use 1:50m Natural Earth shapes, and add clickable dots for tiny countries.
- Map each country to the exact names Discogs uses, and check them with live queries. Include historical names so old records aren't lost: USSR, Yugoslavia, Czechoslovakia, East Germany, Zaire, Upper Volta, Rhodesia and so on. Show the original name on the record.
- If a country has few results, say so honestly and offer one-click ways to widen the search (any decade, any genre, artists from here, neighboring countries). Never pad the crate silently.

## Obscure music
- Score rarity from the Discogs community "have" count, and show that number.
- Add a slider from "Well known" to "Almost nobody has this".
- Sample random pages across the results, not just page one, so each dig is different. Discogs stops at 10,000 results per search, so split big searches by year.
- "Dig" button: a random record within my filters. "Take me anywhere": a random country, genre and decade.

## Playback
- Use the YouTube IFrame player in a persistent bottom player that keeps playing while I browse. Keep the video visible and at least 200x200.
- Serve from http://localhost and send a referrer (strict-origin-when-cross-origin), or YouTube returns error 153.
- If a record has no video, or it's blocked, show a "Find on YouTube" link and let me paste a URL that stays attached to that track.
- Shortcuts: space to play/pause, arrows to flip, S to save, D to dig.

## Playlists
- Each playlist is its own crate with a name, color and label. I can create, rename, reorder by dragging, duplicate and delete with undo.
- Two types: "Songs" and "Samples".
- Sample entries also store multiple timestamp markers with notes ("drum break 1:42"), tap-tempo BPM, key, tags (drums, bass, vocal, keys, strings, horns, texture) and a status: to chop, chopped, used. Clicking a marker plays from that moment, and I can loop between two markers.
- Search and filter across all playlists. Export to CSV, plus full JSON backup and restore.

## Design
Modern and sleek, but it should feel like flipping through a real record crate.
- The crate is the signature element. Sleeves stand in perspective, seen from slightly above, with real cover art. Scroll, drag or arrows flip them forward one by one with weight and a slight spring. The current sleeve lifts toward me. Pulling one out turns it to face me and slides the disc out, which spins while playing.
- Divider cards with tabs separate decades or styles, like in a record shop.
- Playlists use the same crate system, so everything feels like one object. Saving a record animates it dropping into that crate.
- Keep the interface around the crate minimal: near-black neutral surfaces, one warm accent, crisp type, generous space. Let the cover art bring the color. Suggest the crate with edges, shadow and depth, not wood-grain clip art.
- Choose a distinctive typeface pairing. No purple gradients, glass cards everywhere, emoji icons or generic dashboard layouts.
- The map is quiet and dark. Countries glow by how many records match my filters, filled in gradually by a low-priority background queue that never slows what I'm doing.
- Animate transforms and opacity only, at 60fps, and render only the sleeves near the front. Every animation can be interrupted. Respect prefers-reduced-motion.
- Design the loading, empty, offline and missing-cover states properly.
- Desktop first, and usable on a phone-sized screen.

## Swarm it
Build this with parallel subagents, as fast as possible without conflicts.
1. You are the lead. First, alone and quickly: scaffold the project, install all dependencies, and write the shared TypeScript types, API routes, design tokens and component props. Commit that as the contract.
2. Then launch these five subagents at the same time, in one message. Give each the full contract and its own folders, which no other agent may edit:
   - A: server, Discogs and MusicBrainz clients, queue, cache, rarity
   - B: country data, historical names, map, country search
   - C: crate and record components, all their animation
   - D: playlists, sample tools, storage, import/export
   - E: player, filters, app shell, keyboard shortcuts
3. Agents may use mock data only while building. Integrate their work yourself and remove every mock.
4. Then launch three reviewers in parallel: one tests every feature in a real browser, one critiques the design from screenshots, one checks data accuracy and rate limiting. Fix what they find and check again.

## Done means
- Type check, tests and production build all pass, with no console errors.
- You used it in a real browser and looked at screenshots of the map, crate, open record, playlist and empty state.
- These work with live data: Panama / Latin / 1970s, Ethiopia / Jazz / 1970s, Japan / Funk / 1980s, Brazil / any / 1960s, and Tuvalu / any / any (likely sparse).
- Playlists and markers survive a restart.
- If the token is missing or a service is down, finish everything else and tell me exactly what you couldn't test. Never fake results.

Finish with a short summary: how to start it, the decisions you made, and any known limits.