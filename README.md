# Games Organizer

Fair, fresh rotations for badminton (and tennis, Smash Bros, beer pong…), with ad-hoc changes on the fly.
Tell it who's here; it shows the next 3 games and re-plans after every change.

**Stack:** Next.js 16 on Vercel · Neon Postgres (Drizzle ORM) · GitHub Actions CI.

## How it decides who plays

It stores only what happened (games played, who's here). The upcoming games are a forecast,
recomputed after every action by `src/lib/scheduler`. That module is a pure, deterministic beam search
that looks 3 games ahead. In priority order, it aims for:

1. A fair share of games since you arrived. Late arrivals are not compensated for games they missed.
2. No sitting out twice in a row when avoidable.
3. Freshness: few of the same people as your own last game.
4. New partners, then new opponents (per person), then resting with different people.

Ad-hoc rules:

- **Skip my turn:** you rest now and play first in the game after.
- **Put me in:** you play next. Whoever loses their spot plays first in the game after. The same applies to anyone left out of a hand-picked game.
- **New arrival, or someone coming back:** joins the back of the line and plays once everyone already waiting has had a game.
- **Call it a draw:** works at any score (20-20, out of time…). Point difference still uses the score entered.
- **Standings:** points → fewer games → point difference → points scored → earlier arrival → random (stable).

## Develop

```bash
npm install
npm run dev        # http://localhost:3000. Uses an embedded Postgres (PGlite) in ./.pglite, so there's nothing to set up
npm test           # unit + integration tests, including the scheduler benchmark gate
```

The benchmark gate in `src/lib/scheduler/scheduler.test.ts` defines what "fair and fresh" means for 4–9 players.
CI fails if a change makes rotations worse. Don't loosen those limits to get a change through.

## Deploy

1. Create a Neon project (AWS US East 1, which matches Vercel's `iad1` region set in `vercel.json`).
2. Import this repo in Vercel and set `DATABASE_URL` (pooled) and `DATABASE_URL_UNPOOLED` (direct) from Neon.
3. Deploy. `npm run build` runs the migrations in `./drizzle` (using the direct connection) before building.

After changing `src/lib/db/schema.ts`, run `npm run db:generate` and commit the new migration.
