# World Crate

Dig through the world's records by country, genre and decade. Pick a country on the map, flip through a crate of real records from Discogs, play them, and keep songs and samples in crates of your own.

It runs only on your computer. No account, no tracking, nothing is uploaded.

## Start it (Windows)

1. Install [Node.js](https://nodejs.org) (22.13 or newer).
2. Get the code: green **Code** button, **Download ZIP**, then unzip it. Or `git clone`.
3. Make a file called `.env` next to `.env.example`, with this line:

   ```
   DISCOGS_TOKEN=paste-your-token-here
   ```

   The token is free: [discogs.com/settings/developers](https://www.discogs.com/settings/developers), **Generate new token**. Keep it private. `.env` is never committed.
4. Double-click **start.bat**. Or, in a terminal: `npm install` once, then `npm start`.

Your browser opens at http://localhost:4747. Close the black window to stop.

## Check it against live data

`npm run verify` tests your token, every country name, and five real searches, then prints what passed. It takes a few minutes because Discogs allows 60 requests a minute. `npm run verify -- --quick` does the short version.

## Shortcuts

| Key | Does |
| --- | --- |
| Space | Play or pause |
| Left, Right | Flip through the crate |
| Enter or Up | Pull the record out |
| Esc or Down | Put it back |
| S | Save |
| D | Dig one random record |
| Ctrl+K | Find a country |
| ? | Show shortcuts |

## Where your things are

Everything personal is in the `data` folder: playlists, saved links, the cache and automatic backups. Copy that folder to move to another computer, or use **Back up** in the app.

## Good to know

- **Country means where a record was released**, not where the artist is from. Switch to "Artists from here" for that. It uses MusicBrainz, which allows one request a second, so that crate fills up gradually.
- The number on the orange sticker is how many people on Discogs say they own that record.
- Playback is YouTube's own player, so it needs the internet and plays whatever YouTube has.

## Data

Records and images from [Discogs](https://www.discogs.com), artists from [MusicBrainz](https://musicbrainz.org), country shapes from [Natural Earth](https://www.naturalearthdata.com). This app uses Discogs' API but is not affiliated with, sponsored or endorsed by Discogs.

## For developers

`npm run dev`, `npm test`, `npm run typecheck`, `npm run build`. `CONTRACT.md` describes the structure. `npx tsx tests/fake-upstream/app.ts` runs the app against generated test records when there is no token.

The site that used to live in this repository, 100K Sims, is on the `archive/100k-sims` branch.
