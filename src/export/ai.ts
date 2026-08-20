import {mkdir,readdir,rename,rm,stat,writeFile} from 'node:fs/promises';
import path from 'node:path';
import {AI_EXPORT_SCHEMA_VERSION,paths} from '../config.js';
import {resolveFormat} from '../formats.js';
import {CompetitiveQuery,MechanicsQuery,ReadonlyDatabase,type SnapshotRecord} from '../query/index.js';

export interface AiExportOptions {generation?:number;format?:string;month?:string;cutoff?:number;allMechanics?:boolean;databaseFile?:string;outputDirectory?:string}
const line=(value:unknown)=>`${JSON.stringify(value)}\n`;
const pct=(value:number)=>`${(value*100).toFixed(4)}%`;
const rounded=(value:number)=>Number(value.toFixed(8));
const parse=(value:string)=>JSON.parse(value) as Record<string,unknown>;

export async function exportAi(options:AiExportOptions={}):Promise<{directory:string;files:number;bytes:number;counts:Record<string,number>}> {
  if(options.generation!==undefined&&(!Number.isInteger(options.generation)||options.generation<1||options.generation>9))throw new Error('Generation must be 1-9');
  if(Boolean(options.format)!==Boolean(options.month))throw new Error('--format and --month must be provided together');
  const format=options.format?await resolveFormat(options.format):undefined;
  const generation=options.generation??format?.generation;
  const outputDirectory=options.outputDirectory??paths.aiExports;
  const serving=new ReadonlyDatabase(options.databaseFile); const mechanics=new MechanicsQuery(serving); const competitive=new CompetitiveQuery(serving);
  let snapshot:SnapshotRecord|null=null;
  if(format&&options.month)snapshot=competitive.getSnapshot(options.month,format.id,options.cutoff??format.defaultCutoff);
  if(format&&!snapshot)throw new Error(`Snapshot not found: ${options.month}/${format.id}-${options.cutoff??format.defaultCutoff}`);
  const temp=`${outputDirectory}.${process.pid}.tmp`; await rm(temp,{recursive:true,force:true}); await mkdir(path.join(temp,'pokemon-reference'),{recursive:true}); await mkdir(path.join(temp,'examples'),{recursive:true});
  try {
    const db=serving.db;
    const where=generation?' WHERE generation=?':''; const args=generation?[generation]:[];
    const species=db.prepare(`SELECT generation,id FROM species${where} ORDER BY generation,id`).all(...args) as Array<{generation:number;id:string}>;
    const moveRows=db.prepare(`SELECT details_json,generation FROM moves${where} ORDER BY generation,id`).all(...args) as Array<{details_json:string;generation:number}>;
    const itemRows=db.prepare(`SELECT details_json,generation FROM items${where} ORDER BY generation,id`).all(...args) as Array<{details_json:string;generation:number}>;
    const abilityRows=db.prepare(`SELECT details_json,generation FROM abilities${where} ORDER BY generation,id`).all(...args) as Array<{details_json:string;generation:number}>;
    const formats=db.prepare('SELECT id,showdown_id,generation,game_type,category,default_cutoff,level,enabled,notes,aliases_json FROM formats ORDER BY generation,id').all() as Record<string,any>[];
    const rules=db.prepare('SELECT rule_id,rule_type,source,details_json FROM format_rules WHERE format_id=? ORDER BY rule_type,rule_id');
    const usage=new Map(snapshot?competitive.getUsageRanking(snapshot,100000).map(value=>[value.speciesId,value]):[]);
    const profiles:any[]=[];
    for(const key of species){
      const s=mechanics.getSpecies(key.generation,key.id)!; const u=usage.get(s.id);
      const common=(kind:'item'|'ability'|'move'|'spread'|'tera_type')=>snapshot?competitive.getDistribution(snapshot,s.id,kind,20).map(v=>({...v,probability:rounded(v.probability)})):[];
      profiles.push({generation:s.generation,speciesId:s.id,name:s.name,form:s.details.forme??'',baseSpecies:s.details.baseSpecies??s.name,types:s.types,baseStats:s.baseStats,abilities:s.abilities,evolution:{prevo:s.details.prevo??null,evos:s.details.evos??[]},tiers:{singles:s.details.tier??null,doubles:s.details.doublesTier??null,nationalDex:s.details.natDexTier??null},isNonstandard:s.details.isNonstandard??null,learnsetCandidateMoveIds:mechanics.getCandidateMoves(s.generation,s.id),competitive:snapshot&&u?{usage:rounded(u.usage),commonItems:common('item'),commonAbilities:common('ability'),commonMoves:common('move'),commonSpreads:common('spread'),commonTeraTypes:common('tera_type'),sourceSnapshot:snapshot}:null,limitations:['Usage fields are marginal distributions, not correlated full sets.','Learnset candidate IDs are a flat fast index and may omit inheritance context; validate a complete set/team with the authoritative legality service.']});
    }
    await writeFile(path.join(temp,'pokemon-profiles.jsonl'),profiles.map(line).join(''));
    await writeFile(path.join(temp,'moves.jsonl'),moveRows.map(r=>line({generation:r.generation,...parse(r.details_json)})).join(''));
    await writeFile(path.join(temp,'items.jsonl'),itemRows.map(r=>line({generation:r.generation,...parse(r.details_json)})).join(''));
    await writeFile(path.join(temp,'abilities.jsonl'),abilityRows.map(r=>line({generation:r.generation,...parse(r.details_json)})).join(''));
    await writeFile(path.join(temp,'formats.jsonl'),formats.map(r=>line({id:r.id,showdownId:r.showdown_id,generation:r.generation,gameType:r.game_type,category:r.category,defaultCutoff:r.default_cutoff,level:r.level,enabled:Boolean(r.enabled),notes:r.notes,aliases:JSON.parse(r.aliases_json),rules:rules.all(r.id)})).join(''));

    const buckets=[['a','f'],['g','m'],['n','s'],['t','z']] as const;
    for(const [start,end] of buckets){
      const selected=profiles.filter(p=>{const c=String(p.name).toLowerCase()[0]??'';return c>=start&&c<=end;}); if(!selected.length)continue;
      const title=format?.id??(generation?`gen${generation}`:'all-mechanics');
      let markdown=`# ${title}: ${start.toUpperCase()}–${end.toUpperCase()}\n\n`;
      for(const p of selected){markdown+=`## ${p.name}\n\n- ID: \`${p.speciesId}\`\n- Generation: ${p.generation}\n- Type: ${p.types.join(' / ')}\n- Base stats: ${Object.values(p.baseStats).join(' / ')}\n`;if(p.competitive){markdown+=`- Snapshot: ${snapshot!.month}, ${snapshot!.format}, cutoff ${snapshot!.cutoff}\n- Usage: ${pct(p.competitive.usage)}\n\n### Common items\n\n${p.competitive.commonItems.slice(0,10).map((v:any,i:number)=>`${i+1}. \`${v.value}\` — ${pct(v.probability)}`).join('\n')||'No data.'}\n\n### Common moves\n\n${p.competitive.commonMoves.slice(0,10).map((v:any,i:number)=>`${i+1}. \`${v.value}\` — ${pct(v.probability)}`).join('\n')||'No data.'}\n`; }markdown+='\n### Important limitations\n\nThese statistics are marginal distributions and do not prove complete correlated sets. Candidate moves are not a substitute for full format validation.\n\n';}
      await writeFile(path.join(temp,'pokemon-reference',`${title}-${start}-${end}.md`),markdown);
    }
    const counts={pokemonProfiles:profiles.length,moves:moveRows.length,items:itemRows.length,abilities:abilityRows.length,formats:formats.length};
    const metadata=Object.fromEntries((db.prepare('SELECT key,value FROM metadata').all() as Array<{key:string;value:string}>).map(r=>[r.key,r.value]));
    const sourceRows=db.prepare('SELECT month,format,cutoff,source_url,source_sha256 FROM stat_snapshots ORDER BY month,format,cutoff').all();
    const manifest={exportSchemaVersion:AI_EXPORT_SCHEMA_VERSION,createdAt:new Date().toISOString(),databaseSchemaVersion:Number(metadata.schema_version),mechanicsSources:Object.fromEntries(Object.entries(metadata).filter(([k])=>k.startsWith('mechanics_source_')).map(([k,v])=>[k,JSON.parse(v)])),includedGenerations:[...new Set(profiles.map(p=>p.generation))],includedFormats:format?[format.id]:formats.map(r=>r.id),includedSnapshots:snapshot?[snapshot]:[],sources:sourceRows,rowCounts:counts,knownLimitations:['Competitive fields are marginals, not correlated sets.','Exports only reflect explicitly included snapshots.','This bundle is reference data, not an executable battle simulator.','Final legality requires the Showdown validator.']};
    await writeFile(path.join(temp,'manifest.json'),`${JSON.stringify(manifest,null,2)}\n`);
    await writeFile(path.join(temp,'schema.md'),`# AI export schema\n\nSchema version: ${AI_EXPORT_SCHEMA_VERSION}. JSONL files contain exactly one complete JSON object per line. Canonical move details live in \`moves.jsonl\`; Pokémon profiles reference the flat learnset candidate index through \`learnsetCandidateMoveIds\`. That index is useful for retrieval but is not authoritative legality and does not encode every inherited/event combination. Probabilities are decimals rounded to eight places; original weights are retained. Teammate association values are not probabilities. Counter \`probability\` is the upstream KO-or-forced-switch fraction and \`standardError\` is its binomial standard error.\n`);
    await writeFile(path.join(temp,'README.md'),`# Pokémon Battlelab AI bundle\n\nUpload \`manifest.json\`, the relevant bounded files from \`pokemon-reference/\`, and canonical JSONL files as needed. Ask the model to cite the snapshot and distinguish mechanics from observed usage. File upload does not turn a chat model into a battle simulator. Answers are limited to the included generations and explicit monthly snapshots, and usage marginals must not be multiplied into a purported complete-set probability. Validate complete sets and teams with Pokémon Showdown before treating them as legal.\n`);
    await writeFile(path.join(temp,'examples','questions.md'),'# Example questions\n\n- What are the most common Great Tusk moves in the included snapshot?\n- Compare a Pokémon’s base stats across two generation-specific exports.\n- Which facts are mechanics and which are observed marginals?\n');
    serving.close(); await rm(outputDirectory,{recursive:true,force:true}); await rename(temp,outputDirectory);
    const files=await listFiles(outputDirectory); const sizes=await Promise.all(files.map(file=>stat(file))); return {directory:outputDirectory,files:files.length,bytes:sizes.reduce((n,s)=>n+s.size,0),counts};
  } catch(error){serving.close();await rm(temp,{recursive:true,force:true});throw error;}
}
async function listFiles(directory:string):Promise<string[]>{const entries=await readdir(directory,{withFileTypes:true});return(await Promise.all(entries.map(e=>e.isDirectory()?listFiles(path.join(directory,e.name)):Promise.resolve([path.join(directory,e.name)])))).flat();}
