# 100K Sims

Every NFL and NBA game, simulated 100,000 times. Shows win, cover and over/under chances next to the sportsbook's, and builds parlays with their real chance of hitting.

Information only. No bets are placed and no money changes hands. 21+ where legal. Estimates, not guarantees.
If gambling is a problem, call or text 1-800-MY-RESET (1-800-697-3738).

## How it runs

Everything runs on GitHub. There is no server or database to pay for.

| Part | Where |
| --- | --- |
| Fetching, simulating and grading | GitHub Actions, every 30 minutes (`.github/workflows/update.yml`) |
| Saved predictions, odds and results | the `state` branch, so every change to a prediction has a dated commit |
| The website | GitHub Pages (Next.js static export) |
| Live games | the visitor's browser polls ESPN every 30 seconds and reruns 100,000 simulations with a shared seed, so everyone sees the same numbers |

## Setup

1. **Settings > Pages > Source: GitHub Actions.**
2. Optional, for FanDuel odds: get a free key at [the-odds-api.com](https://the-odds-api.com) and add it under **Settings > Secrets and variables > Actions** as `ODDS_API_KEY`. Without it the site uses the DraftKings prices that ESPN publishes.

To pull odds early: **Actions > Update and publish > Run workflow**, and tick the box. It stops when fewer than 3 credits remain.

GitHub can start scheduled jobs a few minutes late, and turns them off after 60 days without repository activity.

## Data

- Scores, schedules, injuries, DraftKings prices: ESPN's public JSON. Undocumented, so all of it goes through `src/lib/adapters/espn.ts`.
- NFL history and closing lines: [nflverse](https://github.com/nflverse).
- NBA box scores: ESPN, in bulk through [sportsdataverse](https://github.com/sportsdataverse), with gaps filled from ESPN directly.
- Kickoff weather: [Open-Meteo](https://open-meteo.com).

If a feed fails, the site keeps the last saved data and says when it was saved. Nothing is filled in.

## Code

- `src/lib/engine` NFL drive-by-drive and NBA possession simulators
- `src/lib/ratings` opponent-adjusted team ratings, quarterbacks, injuries, rest
- `src/lib/pipeline.ts` simulate, price, blend with the market
- `src/lib/parlay.ts` parlay maths and builder
- `scripts/update.ts` the scheduled job
- `scripts/backtest.ts`, `scripts/summarize-backtest.ts` walk-forward accuracy test

```
npm ci
npm test
npm run update -- state public/data
npm run dev
```

## Known limits

- The NFL drive-result tables (2021-2025) and non-quarterback injury sizes (2015-2026) overlap the test seasons, so the NFL model scores are very slightly flattering.
- In testing the model did not beat NFL closing lines. On spreads and totals it had no measurable edge.
- The day-to-day (40%) and "out, but expected back today" (50%) chances of an NBA player sitting are assumptions, not fitted.
- NBA blend weights are borrowed from the NFL test until enough NBA games with saved odds are graded.
