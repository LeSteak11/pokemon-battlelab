import assert from 'node:assert/strict';
import {gzipSync} from 'node:zlib';
import {mkdtemp,readFile,rename,rm,writeFile} from 'node:fs/promises';
import {tmpdir} from 'node:os';
import path from 'node:path';
import {describe,it} from 'node:test';
import Database from 'better-sqlite3';
import {Dex} from '@pkmn/dex';
import {SCHEMA_SQL} from '../src/db/schema.js';
import {publishDatabase} from '../src/db/build.js';
import {exportAi} from '../src/export/ai.js';
import {abilitiesForGeneration,isAvailableInGeneration} from '../src/ingest/showdown.js';
import {normalizeDistributions,validateChaosBytes} from '../src/ingest/smogon.js';
import {CompetitiveQuery,MechanicsQuery,ReadonlyDatabase} from '../src/query/index.js';

describe('generation mechanics',()=>{
  it('filters future entries and preserves generation-specific categories',()=>{
    assert.equal(isAvailableInGeneration(Dex.forGen(1).species.get('Great Tusk'),1),false);
    assert.equal(isAvailableInGeneration(Dex.forGen(1).species.get('Mew'),1),true);
    assert.equal(Dex.forGen(3).moves.get('Shadow Ball').category,'Physical');
    assert.equal(Dex.forGen(4).moves.get('Shadow Ball').category,'Special');
    assert.deepEqual(abilitiesForGeneration({0:'Synchronize'},1),{});
    assert.deepEqual(abilitiesForGeneration({0:'Synchronize'},3),{0:'Synchronize'});
  });
  it('preserves typed Hidden Power lookup keys',()=>{
    const keys=Object.keys(Dex.forGen(3).data.Moves);
    assert(keys.includes('hiddenpowerfire')); assert(keys.includes('hiddenpowerice'));
  });
});

describe('competitive normalization',()=>{
  it('normalizes positive weights and retains raw weights',()=>{
    const values=normalizeDistributions('item',{Leftovers:3,'Choice Band':1,Invalid:0});
    assert.equal(values.length,2); assert.equal(values[0]!.weight,3);
    assert(Math.abs(values.reduce((n,v)=>n+v.probability,0)-1)<1e-12);
  });
  it('rejects malformed and mismatched chaos bytes',()=>{
    assert.throws(()=>validateChaosBytes(gzipSync('{}'),{month:'2026-07',format:'gen9ou',cutoff:1695}));
    const validEnvelope={info:{metagame:'gen9uu',cutoff:1695,'number of battles':1},data:{}};
    assert.throws(()=>validateChaosBytes(gzipSync(JSON.stringify(validEnvelope)),{month:'2026-07',format:'gen9ou',cutoff:1695}),/does not match/);
  });
});

describe('database publication',()=>{
  it('restores the prior database when final publication fails',async()=>{
    const dir=await mkdtemp(path.join(tmpdir(),'battlelab-publish-'));const destination=path.join(dir,'battlelab.sqlite'),temporary=path.join(dir,'new.sqlite');
    await writeFile(destination,'old');await writeFile(temporary,'new');
    const move=async(from:string,to:string)=>{if(from===temporary)throw Object.assign(new Error('injected failure'),{code:'EIO'});await rename(from,to);};
    await assert.rejects(publishDatabase(temporary,destination,move));
    assert.equal(await readFile(destination,'utf8'),'old');await rm(dir,{recursive:true,force:true});
  });
});

async function fixtureDatabase():Promise<{dir:string;file:string}> {
  const dir=await mkdtemp(path.join(tmpdir(),'battlelab-query-')),file=path.join(dir,'fixture.sqlite');const db=new Database(file);db.exec(SCHEMA_SQL);
  db.prepare('INSERT INTO metadata VALUES (?,?)').run('schema_version','2');
  const species={id:'greattusk',name:'Great Tusk',num:984,types:['Ground','Fighting'],abilities:{0:'Protosynthesis'},baseStats:{hp:115,atk:131,def:131,spa:53,spd:53,spe:87},forme:'',baseSpecies:'Great Tusk',evos:[],tier:'OU'};
  db.prepare('INSERT INTO species VALUES (?,?,?,?,?,?,?,?)').run(9,species.id,species.name,species.num,JSON.stringify(species.types),JSON.stringify(species.abilities),JSON.stringify(species.baseStats),JSON.stringify(species));
  const move={id:'earthquake',name:'Earthquake',type:'Ground',category:'Physical',basePower:100,accuracy:100,priority:0,pp:10,target:'allAdjacent',flags:{protect:1}};
  db.prepare('INSERT INTO moves VALUES (?,?,?,?,?,?,?,?,?,?,?,?)').run(9,move.id,move.name,move.type,move.category,move.basePower,JSON.stringify(move.accuracy),move.priority,move.pp,move.target,JSON.stringify(move.flags),JSON.stringify(move));
  db.prepare('INSERT INTO items VALUES (?,?,?,?)').run(9,'leftovers','Leftovers',JSON.stringify({id:'leftovers',name:'Leftovers'}));
  db.prepare('INSERT INTO abilities VALUES (?,?,?,?)').run(9,'protosynthesis','Protosynthesis',JSON.stringify({id:'protosynthesis',name:'Protosynthesis'}));
  db.prepare('INSERT INTO learnset_sources VALUES (?,?,?,?)').run(9,'greattusk','earthquake','9M');
  db.prepare('INSERT OR IGNORE INTO learnset_sources VALUES (?,?,?,?)').run(9,'greattusk','earthquake','9M');
  db.prepare('INSERT INTO formats VALUES (?,?,?,?,?,?,?,?,?,?,?,?,?)').run('gen9ou','gen9ou',9,'singles','smogon',1695,100,1,'fixture',null,null,'[]','{}');
  db.prepare('INSERT INTO stat_snapshots(month,format,cutoff,battles,source_url,source_sha256) VALUES (?,?,?,?,?,?)').run('2026-07','gen9ou',1695,100,'https://example.test','abc');const id=(db.prepare('SELECT id FROM stat_snapshots').get() as {id:number}).id;
  db.prepare('INSERT INTO pokemon_usage VALUES (?,?,?,?,?)').run(id,'greattusk','Great Tusk',50,.25);
  db.prepare('INSERT INTO set_distributions VALUES (?,?,?,?,?,?,?)').run(id,'greattusk','move','earthquake',50,1,null);
  db.prepare('INSERT INTO teammate_associations VALUES (?,?,?,?,?)').run(id,'greattusk','gholdengo','Gholdengo',12);
  db.prepare('INSERT INTO counter_matchups VALUES (?,?,?,?,?,?,?,?)').run(id,'greattusk','hatterene','Hatterene',100,.6,.04,JSON.stringify({n:100,p:.6,d:.04}));db.close();return{dir,file};
}

describe('typed query and AI export',()=>{
  it('returns domain objects and deduplicates learnset sources',async()=>{const fixture=await fixtureDatabase();const db=new ReadonlyDatabase(fixture.file),m=new MechanicsQuery(db),c=new CompetitiveQuery(db);assert.equal(m.getSpecies(9,'greattusk')?.baseStats.spe,87);assert.deepEqual(m.getLearnsetSources(9,'greattusk','earthquake'),['9M']);const s=c.getSnapshot('2026-07','gen9ou',1695)!;assert.equal(c.getTopMoves(s,'greattusk')[0]?.value,'earthquake');assert.equal(c.getTeammates(s,'greattusk')[0]?.rawValue,12);assert(Math.abs(c.getCounters(s,'greattusk')[0]!.conservativeScore-.44)<1e-12);db.close();await rm(fixture.dir,{recursive:true,force:true});});
  it('emits parseable JSONL, bounded Markdown, master docs, and AI instructions',async()=>{const fixture=await fixtureDatabase(),output=path.join(fixture.dir,'ai');const result=await exportAi({generation:9,databaseFile:fixture.file,outputDirectory:output});assert(result.files>=11);for(const name of ['pokemon-profiles.jsonl','moves.jsonl','items.jsonl','abilities.jsonl','formats.jsonl']){const lines=(await readFile(path.join(output,name),'utf8')).trim().split('\n');for(const value of lines)assert.doesNotThrow(()=>JSON.parse(value));}assert.match(await readFile(path.join(output,'pokemon-reference','gen9-g-m.md'),'utf8'),/Important limitations/);assert.match(await readFile(path.join(output,'MASTER-GEN9-MECHANICS.md'),'utf8'),/Master Mechanics Reference/);assert.match(await readFile(path.join(output,'AI-INSTRUCTIONS.txt'),'utf8'),/Never multiply them together/);await rm(fixture.dir,{recursive:true,force:true});});
});
