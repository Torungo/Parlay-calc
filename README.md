# World Crate

**[Open it: torungo.github.io/Parlay-calc](https://torungo.github.io/Parlay-calc/)**

The planet is a record. Pick a country, drop down to it, flip through a crate of real records from there, and save what you like with one press.

There is nothing to install, no account and no key. Open the page and dig.

## How it works

- **The sentence is the search.** "Any music from any year anywhere": click a line to change it. Or click a country, or press **Take me anywhere**.
- **Flip** with the wheel, by dragging, or with the arrow keys. Click the front record to pull it out. Click the sleeve to turn it over for the songs.
- **Save** puts the record into the crate you used last. Press it again to take it out. Two crates are there from the start, Songs and Samples, and you can make more.
- **YouTube, Spotify and Discogs** open a search for the record, or for one song on it.
- In **Your crates** you can write a note for each record. A time in a note, like "1:42 drum break", becomes a link to that moment. There is room for the tempo (tap it) and the key.

| Key | Does |
| --- | --- |
| Left, Right | Flip through the crate |
| Enter or Up | Pull the record out |
| Esc or Down | One step back |
| S | Save, or take out again |
| T | Turn the record over |
| W | Lay them all out |
| D | The next records |
| A | Take me anywhere |
| / or Ctrl+K | Find a country |
| C | Your crates |
| Space | Play or stop |
| ? | Show the keys |

## The records

They come from the whole catalog that [Discogs](https://www.discogs.com) gives away (public domain, CC0), here in the copy [on Kaggle](https://www.kaggle.com/datasets/ofurkancoban/discogs-data-dumps-september-2026) from September 2026. A program goes through all of it and picks the records for this site:

- Only vinyl and shellac, and only the first version of each, so a record stands in the country where it first came out.
- **No song twice, anywhere on the site.** A record that shares a song with one that is already there, by the same artist, stays out: reissues, best-ofs, the single when the album is there. Spelling does not matter. The same song by somebody else is another recording, and stays.
- Small countries choose first. Big countries get more records, but not a hundred times more.
- Every genre and every decade gets its share. No artist fills a crate. Records that were dug up again years later, and styles people sample, stand further in front.

The covers are the pictures of YouTube videos that Discogs links to. Videos disappear, so some records have a printed sleeve with their name instead.

To get newer records: **Actions**, **Records**, **Run workflow**. It takes about half an hour, and the site updates itself.

## Your crates

They are kept in the browser you use, not in this repository and not on a server. The browser also keeps a copy for each day you open the site, the newest 14. To move to another device, or to be safe, save a backup in **Your crates** and restore it on the other one. Crates and backups from the first version of the site come along, with their markers and tags in the note.

On an iPhone, add the site to the Home Screen and use it from there. Safari clears what a website saved when you have not opened it for a week. Home Screen apps are spared that.

## Changing the site

Every push to `main` is tested, built and put online by `.github/workflows/pages.yml`.

- `src/core` has the camera, the light, the state and the address; `src/planet` and `src/crate` draw (WebGL2, no library); `src/ui` is every word and button; `src/records` reads the collection; `src/kept` stores your crates.
- `tools/collection` turns Discogs' file into the collection: `main.go` reads it, `select.ts` chooses, `songs.ts` has the rules for repeated songs. `.github/workflows/records.yml` runs them and puts the result on the branch `records`.
- To work on it: `npm install`, then `git fetch origin records && mkdir -p public/records && git archive FETCH_HEAD | tar -x -C public/records`, then `npm run dev`. Also `npm test`, `npm run typecheck`, `npm run build`.

This site is not part of Discogs. Country shapes: [Natural Earth](https://www.naturalearthdata.com). The site that used to live here, 100K Sims, is on the branch `archive/100k-sims`.
