import {readdir, readFile, rename, rm} from 'node:fs/promises';
import path from 'node:path';
import Database from 'better-sqlite3';
import {DATA_SCHEMA_VERSION, paths} from '../config.js';
import type {MechanicsManifest, NormalizedStatsSnapshot} from '../types.js';
import {SCHEMA_SQL} from './schema.js';

type Row = Record<string, unknown>;

async function readJson<T>(file: string): Promise<T> {
  return JSON.parse(await readFile(file, 'utf8')) as T;
}

async function findJsonFiles(directory: string): Promise<string[]> {
  try {
    const entries = await readdir(directory, {withFileTypes: true});
    const nested = await Promise.all(entries.map(entry => {
      const target = path.join(directory, entry.name);
      return entry.isDirectory() ? findJsonFiles(target) : Promise.resolve(target.endsWith('.json') ? [target] : []);
    }));
    return nested.flat();
  } catch (error) {
    if ((error as NodeJS.ErrnoException).code === 'ENOENT') return [];
    throw error;
  }
}

export async function buildDatabase(generation = 9): Promise<{database: string; snapshots: number}> {
  const mechanicsDir = path.join(paths.normalized, 'mechanics', `gen${generation}`);
  const manifest = await readJson<MechanicsManifest>(path.join(mechanicsDir, 'manifest.json'));
  const [species, moves, items, abilities, learnsets] = await Promise.all([
    readJson<Row[]>(path.join(mechanicsDir, manifest.files.species!)),
    readJson<Row[]>(path.join(mechanicsDir, manifest.files.moves!)),
    readJson<Row[]>(path.join(mechanicsDir, manifest.files.items!)),
    readJson<Row[]>(path.join(mechanicsDir, manifest.files.abilities!)),
    readJson<Array<{speciesId: string; moves: Record<string, string[]>}>>(path.join(mechanicsDir, manifest.files.learnsets!)),
  ]);

  const temporary = `${paths.database}.${process.pid}.tmp`;
  await rm(temporary, {force: true});
  const db = new Database(temporary);
  try {
    db.exec(SCHEMA_SQL);
    const metadata = db.prepare('INSERT INTO metadata (key, value) VALUES (?, ?)');
    const insertSpecies = db.prepare(`INSERT INTO species VALUES (?, ?, ?, ?, ?, ?, ?, ?)`);
    const insertMove = db.prepare(`INSERT INTO moves VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?)`);
    const insertItem = db.prepare(`INSERT INTO items VALUES (?, ?, ?, ?)`);
    const insertAbility = db.prepare(`INSERT INTO abilities VALUES (?, ?, ?, ?)`);
    const insertLearnset = db.prepare(`INSERT OR IGNORE INTO learnset_sources VALUES (?, ?, ?, ?)`);

    db.transaction(() => {
      metadata.run('schema_version', String(DATA_SCHEMA_VERSION));
      metadata.run('built_at', new Date().toISOString());
      metadata.run('mechanics_source', JSON.stringify(manifest.source));
      for (const row of species) insertSpecies.run(generation, row.id, row.name, row.num, JSON.stringify(row.types), JSON.stringify(row.abilities), JSON.stringify(row.baseStats), JSON.stringify(row));
      for (const row of moves) insertMove.run(generation, row.id, row.name, row.type, row.category, row.basePower ?? 0, JSON.stringify(row.accuracy), row.priority ?? 0, JSON.stringify(row));
      for (const row of items) insertItem.run(generation, row.id, row.name, JSON.stringify(row));
      for (const row of abilities) insertAbility.run(generation, row.id, row.name, JSON.stringify(row));
      for (const learnset of learnsets) {
        for (const [moveId, sources] of Object.entries(learnset.moves)) {
          for (const source of sources) insertLearnset.run(generation, learnset.speciesId, moveId, source);
        }
      }
    })();

    const files = (await findJsonFiles(path.join(paths.normalized, 'smogon'))).sort();
    const insertSnapshot = db.prepare(`INSERT INTO stat_snapshots
      (month, format, cutoff, battles, source_url, source_sha256) VALUES (?, ?, ?, ?, ?, ?)`);
    const snapshotId = db.prepare('SELECT id FROM stat_snapshots WHERE month = ? AND format = ? AND cutoff = ?');
    const insertUsage = db.prepare('INSERT INTO pokemon_usage VALUES (?, ?, ?, ?, ?)');
    const insertDistribution = db.prepare('INSERT INTO set_distributions VALUES (?, ?, ?, ?, ?, ?, ?)');
    db.transaction((snapshots: NormalizedStatsSnapshot[]) => {
      for (const snapshot of snapshots) {
        insertSnapshot.run(snapshot.source.month, snapshot.source.format, snapshot.source.cutoff, snapshot.battles, snapshot.source.url, snapshot.source.sha256);
        const found = snapshotId.get(snapshot.source.month, snapshot.source.format, snapshot.source.cutoff) as {id: number};
        for (const pokemon of snapshot.pokemon) {
          insertUsage.run(found.id, pokemon.speciesId, pokemon.speciesName, pokemon.rawCount, pokemon.usage);
          for (const value of pokemon.distributions) {
            insertDistribution.run(found.id, pokemon.speciesId, value.kind, value.value, value.weight, value.probability, value.detail ? JSON.stringify(value.detail) : null);
          }
        }
      }
    })(await Promise.all(files.map(file => readJson<NormalizedStatsSnapshot>(file))));

    const integrity = db.pragma('integrity_check', {simple: true});
    if (integrity !== 'ok') throw new Error(`SQLite integrity check failed: ${String(integrity)}`);
    db.close();
    const backup = `${paths.database}.${process.pid}.backup`;
    await rm(backup, {force: true});
    let hadPrevious = false;
    try {
      await rename(paths.database, backup);
      hadPrevious = true;
    } catch (error) {
      if ((error as NodeJS.ErrnoException).code !== 'ENOENT') throw error;
    }
    try {
      await rename(temporary, paths.database);
      await rm(backup, {force: true});
    } catch (error) {
      if (hadPrevious) await rename(backup, paths.database);
      throw error;
    }
    return {database: paths.database, snapshots: files.length};
  } catch (error) {
    db.close();
    await rm(temporary, {force: true});
    throw error;
  }
}
