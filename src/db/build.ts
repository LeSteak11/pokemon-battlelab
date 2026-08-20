import {readdir, readFile, rename, rm} from 'node:fs/promises';
import path from 'node:path';
import Database from 'better-sqlite3';
import {Dex as ShowdownDex} from '@pkmn/sim';
import {DATA_SCHEMA_VERSION, paths} from '../config.js';
import {loadFormats} from '../formats.js';
import type {MechanicsManifest, NormalizedStatsSnapshot} from '../types.js';
import {SCHEMA_SQL} from './schema.js';

type Row = Record<string, any>;
const json = (value: unknown): string => JSON.stringify(value);
const readJson = async <T>(file: string): Promise<T> => JSON.parse(await readFile(file, 'utf8')) as T;

async function findJsonFiles(directory: string): Promise<string[]> {
  try {
    const entries = await readdir(directory, {withFileTypes: true});
    return (await Promise.all(entries.map(entry => entry.isDirectory()
      ? findJsonFiles(path.join(directory, entry.name))
      : Promise.resolve(entry.name.endsWith('.json') ? [path.join(directory, entry.name)] : [])))).flat();
  } catch (error) {
    if ((error as NodeJS.ErrnoException).code === 'ENOENT') return [];
    throw error;
  }
}

async function mechanicsGenerations(): Promise<number[]> {
  try {
    const entries = await readdir(path.join(paths.normalized, 'mechanics'), {withFileTypes: true});
    return entries.filter(entry => entry.isDirectory() && /^gen[1-9]$/.test(entry.name))
      .map(entry => Number(entry.name.slice(3))).sort((a, b) => a - b);
  } catch (error) {
    if ((error as NodeJS.ErrnoException).code === 'ENOENT') return [];
    throw error;
  }
}

export async function buildDatabase(_generation?: number): Promise<{database: string; generations: number[]; snapshots: number; counts: Record<string, number>}> {
  const generations = await mechanicsGenerations();
  if (!generations.length) throw new Error('No normalized mechanics found; run data:showdown-all');
  const temporary = `${paths.database}.${process.pid}.tmp`;
  await rm(temporary, {force: true});
  const db = new Database(temporary);
  try {
    db.exec(SCHEMA_SQL);
    const metadata = db.prepare('INSERT INTO metadata VALUES (?,?)');
    metadata.run('schema_version', String(DATA_SCHEMA_VERSION));
    metadata.run('built_at', new Date().toISOString());
    const speciesStmt = db.prepare('INSERT INTO species VALUES (?,?,?,?,?,?,?,?)');
    const moveStmt = db.prepare('INSERT INTO moves VALUES (?,?,?,?,?,?,?,?,?,?,?,?)');
    const simple = Object.fromEntries(['items','abilities','conditions','natures'].map(name => [name, db.prepare(`INSERT INTO ${name} VALUES (?,?,?,?)`)]));
    const typeStmt = db.prepare('INSERT INTO types VALUES (?,?,?,?,?)');
    const learnsetStmt = db.prepare('INSERT OR IGNORE INTO learnset_sources VALUES (?,?,?,?)');

    for (const generation of generations) {
      const dir = path.join(paths.normalized, 'mechanics', `gen${generation}`);
      const manifest = await readJson<MechanicsManifest>(path.join(dir, 'manifest.json'));
      if (manifest.generation !== generation || manifest.schemaVersion > DATA_SCHEMA_VERSION) throw new Error(`Invalid mechanics manifest for gen${generation}`);
      const load = <T>(name: string) => readJson<T>(path.join(dir, manifest.files[name]!));
      const [species,moves,items,abilities,types,conditions,natures,learnsets] = await Promise.all([
        load<Row[]>('species'), load<Row[]>('moves'), load<Row[]>('items'), load<Row[]>('abilities'),
        load<Row[]>('types'), load<Row[]>('conditions'), load<Row[]>('natures'),
        load<Array<{speciesId:string;moves:Record<string,string[]>}>>('learnsets'),
      ]);
      db.transaction(() => {
        metadata.run(`mechanics_source_gen${generation}`, json(manifest.source));
        for (const r of species) speciesStmt.run(generation,r.id,r.name,r.num,json(r.types),json(r.abilities),json(r.baseStats),json(r));
        for (const r of moves) moveStmt.run(generation,r.id,r.name,r.type,r.category,r.basePower??0,json(r.accuracy),r.priority??0,r.pp??0,r.target??'',json(r.flags??{}),json(r));
        for (const r of items) simple.items!.run(generation,r.id,r.name,json(r));
        for (const r of abilities) simple.abilities!.run(generation,r.id,r.name,json(r));
        for (const r of conditions) simple.conditions!.run(generation,r.id,r.name??r.id,json(r));
        for (const r of natures) simple.natures!.run(generation,r.id,r.name,json(r));
        for (const r of types) typeStmt.run(generation,r.id,r.name,json(r.effectiveness??r.damageTaken??{}),json(r));
        for (const l of learnsets) for (const [move,sources] of Object.entries(l.moves)) for (const source of sources) learnsetStmt.run(generation,l.speciesId,move,source);
      })();
    }

    const formats = await loadFormats();
    const formatStmt = db.prepare('INSERT INTO formats VALUES (?,?,?,?,?,?,?,?,?,?,?,?,?)');
    const ruleStmt = db.prepare('INSERT OR IGNORE INTO format_rules VALUES (?,?,?,?,?)');
    db.transaction(() => {
      for (const f of formats) {
        const showdown = ShowdownDex.formats.get(f.showdownId);
        if (!showdown.exists) throw new Error(`Showdown format is unavailable: ${f.showdownId}`);
        formatStmt.run(f.id,f.showdownId,f.generation,f.gameType,f.category,f.defaultCutoff,f.level??null,+f.enabled,f.notes,f.startDate??null,f.endDate??null,json(f.aliases??[]),json(showdown));
        const table = ShowdownDex.formats.getRuleTable(showdown);
        for (const [rule,source] of table) ruleStmt.run(f.id,rule,rule.startsWith('-')?'ban':rule.startsWith('+')?'unban':rule.startsWith('!')?'repeal':'rule',source||null,null);
        for (const value of table.complexBans) ruleStmt.run(f.id,json(value),'complex-ban',null,json(value));
        for (const value of table.complexTeamBans) ruleStmt.run(f.id,json(value),'complex-team-ban',null,json(value));
      }
    })();

    const files = (await findJsonFiles(path.join(paths.normalized, 'smogon'))).sort();
    const snapshots = await Promise.all(files.map(file => readJson<NormalizedStatsSnapshot>(file)));
    const snapshotStmt=db.prepare('INSERT INTO stat_snapshots(month,format,cutoff,battles,source_url,source_sha256) VALUES(?,?,?,?,?,?)');
    const snapshotId=db.prepare('SELECT id FROM stat_snapshots WHERE month=? AND format=? AND cutoff=?');
    const usageStmt=db.prepare('INSERT INTO pokemon_usage VALUES(?,?,?,?,?)');
    const distributionStmt=db.prepare('INSERT INTO set_distributions VALUES(?,?,?,?,?,?,?)');
    const teammateStmt=db.prepare('INSERT INTO teammate_associations VALUES(?,?,?,?,?)');
    const counterStmt=db.prepare('INSERT INTO counter_matchups VALUES(?,?,?,?,?,?,?,?)');
    db.transaction(() => {
      for (const s of snapshots) {
        const format=formats.find(f=>f.showdownId===s.source.format||f.id===s.source.format);
        if (!format) throw new Error(`Snapshot format not registered: ${s.source.format}`);
        snapshotStmt.run(s.source.month,format.id,s.source.cutoff,s.battles,s.source.url,s.source.sha256);
        const id=(snapshotId.get(s.source.month,format.id,s.source.cutoff) as {id:number}).id;
        for (const p of s.pokemon) {
          usageStmt.run(id,p.speciesId,p.speciesName,p.rawCount,p.usage);
          for (const d of p.distributions) distributionStmt.run(id,p.speciesId,d.kind,d.value,d.weight,d.probability,d.detail?json(d.detail):null);
          for (const t of p.teammates??[]) teammateStmt.run(id,p.speciesId,t.speciesId,t.speciesName,t.rawValue);
          for (const c of p.counters??[]) counterStmt.run(id,p.speciesId,c.speciesId,c.speciesName,c.encounters,c.probability,c.standardError,json(c.raw));
        }
      }
    })();

    const integrity=db.pragma('integrity_check',{simple:true});
    const foreign=db.pragma('foreign_key_check') as unknown[];
    const badGroups=db.prepare('SELECT 1 FROM set_distributions GROUP BY snapshot_id,species_id,kind HAVING ABS(SUM(probability)-1)>1e-7 LIMIT 1').get();
    if(integrity!=='ok'||foreign.length||badGroups) throw new Error(`Database validation failed: ${json({integrity,foreign,badGroups})}`);
    db.pragma('wal_checkpoint(TRUNCATE)');
    db.close();
    await publishDatabase(temporary,paths.database);
    const serving=new Database(paths.database,{readonly:true});
    const tables=['species','moves','items','abilities','types','conditions','natures','learnset_sources','formats','format_rules','stat_snapshots','pokemon_usage','set_distributions','teammate_associations','counter_matchups'];
    const counts=Object.fromEntries(tables.map(name=>[name,(serving.prepare(`SELECT COUNT(*) count FROM ${name}`).get() as {count:number}).count]));
    serving.close();
    return {database:paths.database,generations,snapshots:files.length,counts};
  } catch(error) {
    if(db.open) db.close();
    await rm(temporary,{force:true});
    throw error;
  }
}

export async function publishDatabase(temporary:string,destination:string,move:(oldPath:string,newPath:string)=>Promise<void>=(oldPath,newPath)=>rename(oldPath,newPath)):Promise<void>{
  const backup=`${destination}.${process.pid}.backup`;
  await rm(backup,{force:true});
  let previous=false;
  try { await move(destination,backup); previous=true; } catch(error) { if((error as NodeJS.ErrnoException).code!=='ENOENT') throw error; }
  try { await move(temporary,destination); await rm(backup,{force:true}); }
  catch(error) { if(previous) await move(backup,destination); throw error; }
}
