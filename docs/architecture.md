# System architecture

## Recommended stack

Use a TypeScript-first monorepo on Node.js 22. `@pkmn/dex` and `@pkmn/data` provide the authoritative mechanics-facing data API; `@pkmn/sim` should be the Phase 2 reference simulator because it tracks current Pokémon Showdown behavior and supports modern formats. Keep `@pkmn/engine` behind a simulator interface as an optional optimized backend: it is valuable for high-volume search, but its generation coverage and compatibility must be verified per format before it becomes authoritative.

SQLite is the local serving store. Its composite, covering indexes fit the engine's point queries—snapshot + species + distribution kind—and its single-file deployment supports offline use. Normalized JSON is the audit/interchange layer. Add Parquet exports only when bulk model training or cross-month analytics justify a columnar representation.

Damage formulas are executable mechanics, not static records. Keep Pokémon Showdown-compatible calculation behind the simulator/damage service and regression-test it rather than copying a formula into the dataset. Likewise, a “speed tier” depends on level, nature, EVs, boosts, items, abilities, weather, and field state. Store base Speed and observed spread marginals; calculate and cache speed hypotheses for the active format instead of publishing a misleading universal tier number.

Do not introduce Python in the online path. A later `packages/research` Python workspace can use PyArrow, Polars, NumPy, or PyTorch for offline calibration and experiments, exporting versioned model artifacts that the TypeScript runtime loads. This keeps battle-time state, simulation, inference, and UI types in one language.

## Target layout

```text
pokemon-battlelab/
├── data/
│   ├── raw/                     # immutable downloaded source snapshots
│   ├── normalized/              # schema-versioned mechanics and stats JSON
│   ├── exports/                 # future Parquet/model exports
│   └── battlelab.sqlite         # disposable, rebuilt serving database
├── docs/
│   └── architecture.md
├── src/
│   ├── ingest/                  # Phase 1 source adapters
│   ├── db/                      # SQLite schema and atomic builder
│   ├── engine/                  # Phase 2 simulator facade and battle state
│   ├── inference/               # Bayesian set posterior and observations
│   ├── search/                  # expectiminimax/MCTS and evaluation
│   ├── bots/                    # heuristic policies and playstyle profiles
│   ├── coach/                   # replay analysis and explanation generation
│   ├── api/                     # local HTTP/WebSocket boundary
│   └── cli.ts
├── apps/
│   └── web/                     # future local React/Vite HUD
├── packages/
│   └── research/                # optional future Python calibration workspace
└── test/
    ├── fixtures/
    ├── unit/
    └── integration/
```

Only Phase 1 directories that contain working code are created now; Phase 2 paths are architectural reservations, not empty scaffolding.

## Implemented Phase 1 pipeline

The pipeline is an extract → validate → normalize → publish sequence:

1. `showdown.ts` reads pinned `@pkmn/dex` 0.10.11 independently for Generations 1–9. It writes species/forms, moves, items, abilities, type effectiveness, conditions, natures, evolution metadata, tiers, nonstandard status, and raw learnset source codes. Availability is filtered by generation; Gen 1–2 ability/nature tables are empty.
2. `smogon.ts` downloads an explicit monthly compressed chaos file, caches the original bytes, records SHA-256, validates the envelope and required distributions, and converts names to Showdown-style IDs.
3. Each weighted chaos marginal is converted to `weight / sum(positive weights)` within `(snapshot, species, kind)`. The original weight is retained so future aggregation does not compound rounding.
4. Teammates and checks/counters are stored separately. [Smogon's upstream generator](https://github.com/smogon/usage-stats/blob/main/src/batchMovesetCounter.ts) defines counter `n` as weighted encounters, `p` as the fraction where the subject was KOed or switched out, and `d = sqrt(p(1-p)/n)` as the binomial standard error. Teammate association weights remain raw because they are not probabilities.
5. `build.ts` constructs a temporary SQLite file, imports each mechanics generation and all snapshots in transactions, imports pinned Showdown rules, runs integrity/foreign-key/probability checks, checkpoints, and only then swaps the serving database. A failed publication restores the prior database.
6. `validate.ts` independently checks SQLite integrity, foreign keys, nine-generation coverage, and every marginal probability group.

### Reproducibility rules

- Never use an implicit “latest” month in a committed job; pass `YYYY-MM`, format, and cutoff.
- Treat files under `data/raw` as immutable cache entries. Source URL and compressed-byte SHA-256 identify a snapshot.
- Version normalized schemas independently of application versions.
- Rebuild the database rather than migrating generated data in place.
- Pin `@pkmn/dex`; upgrades are deliberate data revisions and should produce manifest diffs.

## Unified serving schema

The central keys are canonical Showdown IDs. Mechanics tables use `(generation, id)`. Competitive tables use a stable `snapshot_id`, with a uniqueness constraint on `(month, format, cutoff)`.

| Table | Important columns | Hot access path |
| --- | --- | --- |
| `species` | generation, id, types, abilities, base stats, complete JSON | exact species lookup |
| `moves` | generation, id, type, category, power, accuracy, priority | damage/search move lookup |
| `learnset_sources` | generation, species, move, source code | legality candidates and reverse move lookup |
| `formats`, `format_rules` | registry metadata, Showdown rules/bans and provenance | format and ban lookup |
| `stat_snapshots` | month, format, cutoff, battles, URL, SHA-256 | snapshot selection |
| `pokemon_usage` | snapshot, species, raw count, weighted usage | team/species prior |
| `set_distributions` | snapshot, species, kind, value, weight, probability | posterior prior lookup ordered by probability |
| `teammate_associations` | snapshot, species, teammate, raw association value | pairwise teammate lookup |
| `counter_matchups` | snapshot, species, counter, n/p/d | conservative counter lookup |

`set_distributions.kind` is one of `ability`, `item`, `move`, `spread`, or `tera_type`. A spread retains its original `Nature:HP/Atk/Def/SpA/SpD/Spe` key plus parsed detail JSON. The covering index `(snapshot_id, species_id, kind, probability DESC)` keeps the engine's main prior query local to a narrow B-tree range.

Chaos data supplies marginals, not a joint set distribution. Multiplying item, ability, move, and spread probabilities assumes independence and will invent implausible combinations. Phase 2 should represent this explicitly: use chaos marginals as evidence, apply hard legality constraints, and add curated/full-set sources or learned correlations before sampling complete sets.

### Authoritative legality boundary

`learnset_sources` is an auditable candidate table, not a complete team validator. `src/legality` implements a typed boundary backed by pinned `@pkmn/sim` `TeamValidator` and `@pkmn/data` learnset logic. Fixtures cover a normal OU set, illegal move, ban, form item, shiny event, National Dex Mega, and Doubles OU. Complete-set validation remains context-sensitive; candidate membership alone is never labeled authoritative.

## AI exports and query service

`src/query` prepares parameterized read-only statements and maps rows to domain objects. It avoids leaking SQLite rows into future engine code. `data:export-ai` produces JSONL canonical records, profile references, a provenance manifest, usage instructions, schema notes, examples, and four alphabetic Markdown partitions per included scope.

The reference benchmark used Node v22.22.2 on Windows 10 x64, AMD Ryzen 5 5600T, 15.9 GiB RAM, 1,000 warmups and 20,000 timed warm-cache iterations per operation. Results in microseconds (average / p50 / p95 / p99): species 9.974 / 9.3 / 11.7 / 19.0; move 10.089 / 9.5 / 12.9 / 20.2; learnset 6.906 / 6.3 / 10.1 / 15.4; top-move distribution 39.039 / 36.7 / 48.9 / 76.4. These are environment-specific measurements, not a universal sub-millisecond guarantee.

## Supported registry and limitations

The registry supports `gen9ou`, `gen9ubers`, `gen9uu`, `gen9ru`, `gen9nationaldex`, `gen9doublesou`, and historical `gen1ou`–`gen8ou`. VGC is intentionally absent until exact regulation format IDs and dates are verified. Only July 2026 Gen 9 OU at cutoff 1695 is in the checked-in sample manifest; a registered format does not imply that a snapshot exists for every month/cutoff.

The database does not contain executable damage formulas or universal speed tiers. Chaos data is marginal rather than a joint distribution. Teammate association is not normalized. Counter estimates are observational. AI reference outputs reflect only their included sources and cannot execute battles.

## Licensing and attribution

Pokémon Showdown and `@pkmn/*` are MIT-licensed; package versions are recorded in generated manifests. Smogon usage statistics are public upstream data and each imported file retains its source URL and compressed-byte SHA-256. Pokémon is a trademark of Nintendo / Creatures Inc. / GAME FREAK Inc. This project is unaffiliated and not endorsed.

## Phase 2 roadmap

1. Define a simulator-neutral `BattleAdapter`; implement `@pkmn/sim` first and establish deterministic replay fixtures.
2. Parse Showdown protocol into a partially observed immutable battle state. Keep facts, inferred beliefs, and simulated hypotheses separate.
3. Build a Bayesian set posterior that starts from snapshot priors and conditions on revealed move, item, ability, damage, speed order, and team context.
4. Establish greedy damage, type-advantage, and switch heuristics before search. They become benchmarks and rollout policies.
5. Add simultaneous-action expectiminimax for shallow exact branches, then information-set MCTS for larger horizons. Report uncertainty and compute budget alongside equity.
6. Run replay coaching through the same decision service used live; persist candidate actions, assumptions, RNG branches, and counterfactual EV so explanations remain inspectable.
7. Serve a local API to a React/Vite interface. Keep computation in workers so simulation cannot freeze the HUD.

## Acceptance gates

- A clean checkout can reproduce a byte-source-identified normalized snapshot and a valid SQLite database with one documented command.
- Every published artifact has schema version, source coordinates, and checksum/version provenance.
- Probability groups sum to one within numerical tolerance; zero/invalid weights never enter priors.
- Database replacement is atomic: a failed build leaves the previous serving file intact.
- Legality tests use the authoritative validator and include event/transfer, form, National Dex, and registered doubles cases. Add regulation-specific fixtures when a verified VGC entry is registered.
- Phase 2 simulator outputs are regression-tested against known Pokémon Showdown replays before any coaching claim is trusted.
