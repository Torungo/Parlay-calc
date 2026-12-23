# World Crate

**[Open it: torungo.github.io/Parlay-calc](https://torungo.github.io/Parlay-calc/)**

Dig through the world's records by country, genre and decade. Pick a country on the map, flip through a crate of real records from Discogs, play them, and keep songs and samples in crates of your own.

It is a website. There is nothing to download, install or keep running.

## The first time

Discogs wants to know who is asking, so each browser needs a free token once:

1. Sign in at [discogs.com/settings/developers](https://www.discogs.com/settings/developers) and press **Generate new token**.
2. Open World Crate and paste it.

The token stays in that browser and is sent to Discogs only. It is never in this repository, and other people who open the site cannot use it. Take it out again under **?**, **Change or remove the Discogs token**. To make it useless everywhere, generate a new one on the Discogs page.

On an iPhone, first add the site to the Home Screen (Share, **Add to Home Screen**), then open it from there and paste the token. Safari clears what a website saved when you have not used that site for a week. Home Screen apps are spared that.

## No song twice

Discogs lists every pressing on its own: the first single, the reissue, the promo, the one from the country next door. World Crate shows each song once:

- Versions of the same Discogs master count as one record.
- So do two records by the same artist that share a song name. "Carmen / Old Buzzard" and "Carmen / Nueva York" share Carmen, so only one of them is in the crate. Remasters, reissues, live and instrumental versions in the title do not make it another song.
- Of several copies, the one with a cover is shown, then the oldest.
- **Dig again** brings songs you have not seen since you opened the page, until there are none left.
- The same song by another artist stays. That is another recording.

A search result only has the title of a record. When a song hides inside an album with another name, there is no way to know without opening that album.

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

Your crates, markers and pasted links are kept in the browser you use, not in this repository and not on a server. The browser also keeps a copy for each day you open the site, 14 at most. You find them under **Restore from a backup**.

To move to another device, or to be safe: **Your crates**, the **...** menu, **Save a backup**. Then **Restore from a backup** on the other one. Backups from the first version, the one that ran on your computer, work too.

## Good to know

- **Country means where a record was released**, not where the artist is from. Switch to "Artists from here" for that. It uses MusicBrainz, which allows one question a second, so that crate fills up gradually.
- Discogs allows 60 requests a minute. When that is used up, the crate says how long it waits.
- The number on the sticker is how many people on Discogs say they own that record. It is orange when almost nobody does.
- Playback is YouTube's own player, so it plays whatever YouTube has.

## Data

Records and images from [Discogs](https://www.discogs.com), artists from [MusicBrainz](https://musicbrainz.org), country shapes from [Natural Earth](https://www.naturalearthdata.com). This application uses Discogs' API but is not affiliated with, sponsored or endorsed by Discogs. "Discogs" is a trademark of Zink Media, LLC.

## Changing the site

Every push to `main` is tested, built and put online by `.github/workflows/pages.yml`. That takes about two minutes.

- `src/engine` does what a server would: it asks Discogs and MusicBrainz, keeps the answers and your crates in the browser (IndexedDB), and picks what goes into a crate. `songs.ts` has the rules for repeated songs.
- `src/map`, `src/crate`, `src/player`, `src/playlists`, `src/filters` and `src/app` are the screens.
- `npm install`, then `npm run dev`, `npm test`, `npm run typecheck`, `npm run build`.
- `npm run standin` starts a stand-in for Discogs, MusicBrainz and YouTube with made-up records. The tests use the same one.

The site that used to live here, 100K Sims, is on the branch `archive/100k-sims`.
