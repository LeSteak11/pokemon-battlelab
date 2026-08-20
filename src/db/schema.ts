export const SCHEMA_SQL = `
PRAGMA journal_mode = WAL;
PRAGMA synchronous = NORMAL;
PRAGMA foreign_keys = ON;

CREATE TABLE IF NOT EXISTS metadata (
  key TEXT PRIMARY KEY,
  value TEXT NOT NULL
) WITHOUT ROWID;

CREATE TABLE IF NOT EXISTS species (
  generation INTEGER NOT NULL,
  id TEXT NOT NULL,
  name TEXT NOT NULL,
  num INTEGER NOT NULL,
  types_json TEXT NOT NULL,
  abilities_json TEXT NOT NULL,
  base_stats_json TEXT NOT NULL,
  details_json TEXT NOT NULL,
  PRIMARY KEY (generation, id)
) WITHOUT ROWID;

CREATE TABLE IF NOT EXISTS moves (
  generation INTEGER NOT NULL,
  id TEXT NOT NULL,
  name TEXT NOT NULL,
  type TEXT NOT NULL,
  category TEXT NOT NULL,
  base_power INTEGER NOT NULL,
  accuracy_json TEXT NOT NULL,
  priority INTEGER NOT NULL,
  details_json TEXT NOT NULL,
  PRIMARY KEY (generation, id)
) WITHOUT ROWID;

CREATE TABLE IF NOT EXISTS items (
  generation INTEGER NOT NULL,
  id TEXT NOT NULL,
  name TEXT NOT NULL,
  details_json TEXT NOT NULL,
  PRIMARY KEY (generation, id)
) WITHOUT ROWID;

CREATE TABLE IF NOT EXISTS abilities (
  generation INTEGER NOT NULL,
  id TEXT NOT NULL,
  name TEXT NOT NULL,
  details_json TEXT NOT NULL,
  PRIMARY KEY (generation, id)
) WITHOUT ROWID;

CREATE TABLE IF NOT EXISTS learnset_sources (
  generation INTEGER NOT NULL,
  species_id TEXT NOT NULL,
  move_id TEXT NOT NULL,
  source TEXT NOT NULL,
  PRIMARY KEY (generation, species_id, move_id, source)
) WITHOUT ROWID;
CREATE INDEX IF NOT EXISTS learnset_by_move
  ON learnset_sources (generation, move_id, species_id);

CREATE TABLE IF NOT EXISTS stat_snapshots (
  id INTEGER PRIMARY KEY,
  month TEXT NOT NULL,
  format TEXT NOT NULL,
  cutoff INTEGER NOT NULL,
  battles INTEGER NOT NULL,
  source_url TEXT NOT NULL,
  source_sha256 TEXT NOT NULL,
  UNIQUE (month, format, cutoff)
);

CREATE TABLE IF NOT EXISTS pokemon_usage (
  snapshot_id INTEGER NOT NULL REFERENCES stat_snapshots(id) ON DELETE CASCADE,
  species_id TEXT NOT NULL,
  species_name TEXT NOT NULL,
  raw_count INTEGER NOT NULL,
  usage REAL NOT NULL,
  PRIMARY KEY (snapshot_id, species_id)
) WITHOUT ROWID;
CREATE INDEX IF NOT EXISTS usage_ranking ON pokemon_usage (snapshot_id, usage DESC);

CREATE TABLE IF NOT EXISTS set_distributions (
  snapshot_id INTEGER NOT NULL REFERENCES stat_snapshots(id) ON DELETE CASCADE,
  species_id TEXT NOT NULL,
  kind TEXT NOT NULL CHECK (kind IN ('ability', 'item', 'move', 'spread', 'tera_type')),
  value TEXT NOT NULL,
  weight REAL NOT NULL,
  probability REAL NOT NULL CHECK (probability >= 0 AND probability <= 1),
  detail_json TEXT,
  PRIMARY KEY (snapshot_id, species_id, kind, value)
) WITHOUT ROWID;
CREATE INDEX IF NOT EXISTS distribution_lookup
  ON set_distributions (snapshot_id, species_id, kind, probability DESC);
`;
