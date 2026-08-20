# Pokémon Battlelab

Pokémon Battlelab is an offline-first, generation-aware mechanics and competitive-statistics pipeline. Phase 1 exports Pokémon Showdown mechanics for Generations 1–9, imports explicit Smogon chaos snapshots, builds an indexed SQLite serving database, validates complete sets/teams with Pokémon Showdown, and creates bounded AI reference bundles. It does **not** implement battles, damage calculation, MCTS, bots, or a GUI.

## Reproducible build

Requires Node.js 22 or newer. Source versions are pinned to `@pkmn/dex`, `@pkmn/data`, and `@pkmn/sim` 0.10.11.

```powershell
npm install
npm run data:showdown-all
npm run data:smogon-batch -- --manifest config/snapshots/2026-07.json
npm run data:build
npm run data:check
npm run data:export-ai -- --generation 9 --format gen9ou --month 2026-07 --cutoff 1695
```

There is no implicit latest month and no fallback cutoff. Every raw compressed download records its URL and SHA-256; downloaded bytes are published to the cache only after their envelope matches the requested month/format/cutoff. Valid cached downloads are reused, transient failures are retried, and batch results report unavailable targets without substituting another file.

## Commands

| Command | Purpose |
| --- | --- |
| `npm run data:showdown -- --generation 1` | Export one generation independently |
| `npm run data:showdown-all` | Export Generations 1–9 |
| `npm run data:smogon -- --month YYYY-MM --format ID --cutoff N` | Fetch and normalize one explicit chaos snapshot |
| `npm run data:smogon-batch -- --month YYYY-MM --group current` | Resolve a checked-in format group for an explicit month |
| `npm run data:smogon-batch -- --manifest FILE` | Resume an explicit snapshot manifest |
| `npm run data:build` | Transactionally build and validate SQLite, then replace on success |
| `npm run data:export-ai -- --generation 9 --format gen9ou --month 2026-07 --cutoff 1695` | Create a filtered JSONL/Markdown bundle |
| `npm run data:export-ai -- --all-mechanics` | Export all mechanics in SQLite |
| `npm run data:check` | Check integrity, foreign keys, nine-generation coverage, and probability sums |
| `npm run benchmark` | Measure representative warm-cache query latency |
| `npm test` / `npm run typecheck` | Run tests / static checks |

## Supported formats

The checked-in registry contains current `gen9ou`, `gen9ubers`, `gen9uu`, `gen9ru`, `gen9nationaldex`, and `gen9doublesou`, plus historical `gen1ou` through `gen8ou`. No VGC regulation is registered: regulation IDs and date ranges must be verified before adding one, and the project does not guess either.

## Data model and boundaries

- Mechanics are generation-specific facts keyed by `(generation, id)`. Gen 1–2 have no abilities or natures, move categories reflect the pre-/post-Gen 4 split, type charts are generation-specific, and typed Hidden Power keys remain distinct.
- Format rules and bans come from the pinned Pokémon Showdown format table and are stored separately from mechanics.
- `learnset_sources` is a fast candidate index. `ShowdownLegalityService` is the authoritative boundary for inheritance, events, transfers, form requirements, clauses, bans, National Dex, and doubles rules.
- Chaos item, ability, move, spread, and Tera fields are marginal distributions. They are not complete correlated sets and must not be multiplied into a claimed full-set probability.
- Teammate values are upstream weighted association values, not probabilities. Counter `p` is the observed KO-or-forced-switch fraction; `d = sqrt(p(1-p)/n)` is its standard error. Original values are retained.
- AI conclusions are derived interpretations, not source data. Uploading exports to a model does not make it a battle simulator.

## Query example

```ts
import {ReadonlyDatabase, MechanicsQuery, CompetitiveQuery} from './src/query/index.js';

const database = new ReadonlyDatabase();
const mechanics = new MechanicsQuery(database);
const competitive = new CompetitiveQuery(database);
const tusk = mechanics.getSpecies(9, 'greattusk');
const snapshot = competitive.getSnapshot('2026-07', 'gen9ou', 1695);
const moves = snapshot ? competitive.getTopMoves(snapshot, 'greattusk', 10) : [];
database.close();
```

## Generated files and troubleshooting

`data/raw/`, `data/normalized/`, `data/exports/`, and `data/battlelab.sqlite*` are ignored by Git. A missing Smogon snapshot is normally an upstream format/month/cutoff gap: verify the exact URL, choose a genuinely published cutoff, update an explicit manifest, and rerun. Do not rename another snapshot into place. If a cached file is corrupt, remove that exact cache file and refetch; the normalizer will reject malformed or mismatched bytes.

To upgrade `@pkmn`, update all three packages together, run `data:showdown-all`, review generation manifests and format-rule diffs, rebuild SQLite, then run `typecheck`, tests, and `data:check`. Treat changed manifests as a deliberate mechanics revision.

See [docs/architecture.md](docs/architecture.md) for schema, provenance, benchmarks, licensing, and limitations.
