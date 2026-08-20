# Pokémon Battlelab

Offline-first competitive Pokémon data, simulation, inference, and coaching. Phase 1 builds a reproducible local mechanics and usage-statistics database; Phase 2 will consume that database without requiring a network connection.

## First data build

Requires Node.js 22 or newer.

```powershell
npm install
npm run data:sync -- --month 2026-07 --format gen9ou --cutoff 1695
npm run data:check
```

The date, format, and rating cutoff are explicit so a build can be reproduced. Add further snapshots one at a time, then rebuild SQLite:

```powershell
npm run data:smogon -- --month 2026-07 --format gen9doublesou --cutoff 1825
npm run data:build
```

Generated artifacts are intentionally ignored by Git:

- `data/raw/`: immutable source downloads, including Smogon `.json.gz` files.
- `data/normalized/`: readable, versioned JSON snapshots.
- `data/battlelab.sqlite`: replace-on-success serving database.

See [docs/architecture.md](docs/architecture.md) for the full system design, schema, and phased execution plan.

## Commands

| Command | Purpose |
| --- | --- |
| `npm run data:showdown -- --generation 9` | Export mechanics and raw learnset source codes from `@pkmn/dex` |
| `npm run data:smogon -- --month YYYY-MM --format FORMAT --cutoff N` | Download, validate, checksum, and normalize one chaos snapshot |
| `npm run data:build` | Atomically rebuild the indexed SQLite database |
| `npm run data:check` | Check integrity, foreign keys, row counts, and probability sums |
| `npm test` | Run unit tests |
| `npm run typecheck` | Check TypeScript types |

Pokémon Showdown and `@pkmn/*` source code are MIT-licensed. Smogon usage statistics are public data. Pokémon is a trademark of Nintendo / Creatures Inc. / GAME FREAK Inc.; this project is not affiliated with or endorsed by them.
