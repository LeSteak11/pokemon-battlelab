export const SCHEMA_SQL = `
PRAGMA journal_mode = WAL;
PRAGMA synchronous = NORMAL;
PRAGMA foreign_keys = ON;
CREATE TABLE metadata (key TEXT PRIMARY KEY, value TEXT NOT NULL) WITHOUT ROWID;
CREATE TABLE species (generation INTEGER NOT NULL CHECK(generation BETWEEN 1 AND 9),id TEXT NOT NULL,name TEXT NOT NULL,num INTEGER NOT NULL,types_json TEXT NOT NULL,abilities_json TEXT NOT NULL,base_stats_json TEXT NOT NULL,details_json TEXT NOT NULL,PRIMARY KEY(generation,id)) WITHOUT ROWID;
CREATE TABLE moves (generation INTEGER NOT NULL,id TEXT NOT NULL,name TEXT NOT NULL,type TEXT NOT NULL,category TEXT NOT NULL,base_power INTEGER NOT NULL,accuracy_json TEXT NOT NULL,priority INTEGER NOT NULL,pp INTEGER NOT NULL,target TEXT NOT NULL,flags_json TEXT NOT NULL,details_json TEXT NOT NULL,PRIMARY KEY(generation,id)) WITHOUT ROWID;
CREATE TABLE items (generation INTEGER NOT NULL,id TEXT NOT NULL,name TEXT NOT NULL,details_json TEXT NOT NULL,PRIMARY KEY(generation,id)) WITHOUT ROWID;
CREATE TABLE abilities (generation INTEGER NOT NULL,id TEXT NOT NULL,name TEXT NOT NULL,details_json TEXT NOT NULL,PRIMARY KEY(generation,id)) WITHOUT ROWID;
CREATE TABLE types (generation INTEGER NOT NULL,id TEXT NOT NULL,name TEXT NOT NULL,effectiveness_json TEXT NOT NULL,details_json TEXT NOT NULL,PRIMARY KEY(generation,id)) WITHOUT ROWID;
CREATE TABLE conditions (generation INTEGER NOT NULL,id TEXT NOT NULL,name TEXT NOT NULL,details_json TEXT NOT NULL,PRIMARY KEY(generation,id)) WITHOUT ROWID;
CREATE TABLE natures (generation INTEGER NOT NULL,id TEXT NOT NULL,name TEXT NOT NULL,details_json TEXT NOT NULL,PRIMARY KEY(generation,id)) WITHOUT ROWID;
CREATE TABLE learnset_sources (generation INTEGER NOT NULL,species_id TEXT NOT NULL,move_id TEXT NOT NULL,source TEXT NOT NULL,PRIMARY KEY(generation,species_id,move_id,source),FOREIGN KEY(generation,species_id) REFERENCES species(generation,id)) WITHOUT ROWID;
CREATE INDEX learnset_by_move ON learnset_sources(generation,move_id,species_id);
CREATE TABLE formats (id TEXT PRIMARY KEY,showdown_id TEXT NOT NULL UNIQUE,generation INTEGER NOT NULL,game_type TEXT NOT NULL,category TEXT NOT NULL,default_cutoff INTEGER NOT NULL,level INTEGER,enabled INTEGER NOT NULL,notes TEXT NOT NULL,start_date TEXT,end_date TEXT,aliases_json TEXT NOT NULL,details_json TEXT NOT NULL) WITHOUT ROWID;
CREATE TABLE format_rules (format_id TEXT NOT NULL REFERENCES formats(id) ON DELETE CASCADE,rule_id TEXT NOT NULL,rule_type TEXT NOT NULL,source TEXT,details_json TEXT,PRIMARY KEY(format_id,rule_id,rule_type)) WITHOUT ROWID;
CREATE INDEX format_rule_lookup ON format_rules(format_id,rule_type,rule_id);
CREATE TABLE stat_snapshots (id INTEGER PRIMARY KEY,month TEXT NOT NULL,format TEXT NOT NULL REFERENCES formats(id),cutoff INTEGER NOT NULL,battles INTEGER NOT NULL,source_url TEXT NOT NULL,source_sha256 TEXT NOT NULL,UNIQUE(month,format,cutoff));
CREATE INDEX snapshot_lookup ON stat_snapshots(month,format,cutoff);
CREATE TABLE pokemon_usage (snapshot_id INTEGER NOT NULL REFERENCES stat_snapshots(id) ON DELETE CASCADE,species_id TEXT NOT NULL,species_name TEXT NOT NULL,raw_count INTEGER NOT NULL,usage REAL NOT NULL,PRIMARY KEY(snapshot_id,species_id)) WITHOUT ROWID;
CREATE INDEX usage_ranking ON pokemon_usage(snapshot_id,usage DESC);
CREATE TABLE set_distributions (snapshot_id INTEGER NOT NULL REFERENCES stat_snapshots(id) ON DELETE CASCADE,species_id TEXT NOT NULL,kind TEXT NOT NULL CHECK(kind IN ('ability','item','move','spread','tera_type')),value TEXT NOT NULL,weight REAL NOT NULL,probability REAL NOT NULL CHECK(probability BETWEEN 0 AND 1),detail_json TEXT,PRIMARY KEY(snapshot_id,species_id,kind,value)) WITHOUT ROWID;
CREATE INDEX distribution_lookup ON set_distributions(snapshot_id,species_id,kind,probability DESC);
-- Upstream teammate values are weighted association values, not probabilities.
CREATE TABLE teammate_associations (snapshot_id INTEGER NOT NULL REFERENCES stat_snapshots(id) ON DELETE CASCADE,species_id TEXT NOT NULL,teammate_id TEXT NOT NULL,teammate_name TEXT NOT NULL,raw_value REAL NOT NULL,PRIMARY KEY(snapshot_id,species_id,teammate_id)) WITHOUT ROWID;
CREATE INDEX teammate_lookup ON teammate_associations(snapshot_id,species_id,raw_value DESC);
-- p is the KO-or-forced-switch fraction; d is its standard error.
CREATE TABLE counter_matchups (snapshot_id INTEGER NOT NULL REFERENCES stat_snapshots(id) ON DELETE CASCADE,species_id TEXT NOT NULL,counter_id TEXT NOT NULL,counter_name TEXT NOT NULL,encounters REAL NOT NULL,probability REAL NOT NULL,standard_error REAL NOT NULL,raw_json TEXT NOT NULL,PRIMARY KEY(snapshot_id,species_id,counter_id)) WITHOUT ROWID;
CREATE INDEX counter_lookup ON counter_matchups(snapshot_id,species_id,probability DESC);
`;
