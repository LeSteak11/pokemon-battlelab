# Compact AI knowledge bundles

Run `npm run data:export-knowledge` to generate two isolated, upload-ready bundles:

- `showdown/`: generation-specific Pokémon Showdown mechanics, formats, rules, and the locally ingested competitive snapshots.
- `champions/`: Pokémon Champions mechanics and format data from a pinned current Pokémon Showdown implementation reference, plus separately labeled official-source facts.

Each bundle is deliberately capped at three to five files. Generated files are local artifacts and are ignored by Git.

The bundles contain factual records and reproducible metadata. They are not battle simulators and do not contain live coaching opinions.
