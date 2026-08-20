import Database from 'better-sqlite3';
import {paths} from './config.js';

const db = new Database(paths.database, {readonly: true, fileMustExist: true});
try {
  const integrity = db.pragma('integrity_check', {simple: true});
  const foreignKeys = db.pragma('foreign_key_check') as unknown[];
  const invalidProbabilities = db.prepare(`
    SELECT snapshot_id, species_id, kind, SUM(probability) AS total
    FROM set_distributions
    GROUP BY snapshot_id, species_id, kind
    HAVING ABS(SUM(probability) - 1.0) > 0.0000001
  `).all();
  const counts = {
    species: (db.prepare('SELECT COUNT(*) AS count FROM species').get() as {count: number}).count,
    moves: (db.prepare('SELECT COUNT(*) AS count FROM moves').get() as {count: number}).count,
    learnsetSources: (db.prepare('SELECT COUNT(*) AS count FROM learnset_sources').get() as {count: number}).count,
    snapshots: (db.prepare('SELECT COUNT(*) AS count FROM stat_snapshots').get() as {count: number}).count,
    distributions: (db.prepare('SELECT COUNT(*) AS count FROM set_distributions').get() as {count: number}).count,
    generations: (db.prepare('SELECT COUNT(DISTINCT generation) AS count FROM species').get() as {count: number}).count,
    formats: (db.prepare('SELECT COUNT(*) AS count FROM formats').get() as {count: number}).count,
    formatRules: (db.prepare('SELECT COUNT(*) AS count FROM format_rules').get() as {count: number}).count,
    teammates: (db.prepare('SELECT COUNT(*) AS count FROM teammate_associations').get() as {count: number}).count,
    counters: (db.prepare('SELECT COUNT(*) AS count FROM counter_matchups').get() as {count: number}).count,
  };
  if (integrity !== 'ok' || foreignKeys.length || invalidProbabilities.length || counts.generations !== 9) {
    throw new Error(JSON.stringify({integrity, foreignKeys, invalidProbabilities}, null, 2));
  }
  console.log({ok: true, ...counts});
} finally {
  db.close();
}
