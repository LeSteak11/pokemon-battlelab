import {buildDatabase} from './db/build.js';
import {ingestAllShowdown, ingestShowdown} from './ingest/showdown.js';
import {ingestSmogon, ingestSmogonBatch} from './ingest/smogon.js';
import {exportAi} from './export/ai.js';
import {exportCompactKnowledge} from './export/compact-knowledge.js';

function option(name: string): string | undefined {
  const index = process.argv.indexOf(`--${name}`);
  return index >= 0 ? process.argv[index + 1] : undefined;
}

function required(name: string): string {
  const value = option(name);
  if (!value) throw new Error(`Missing required option --${name}`);
  return value;
}

async function main(): Promise<void> {
  const command = process.argv[2];
  const generation = Number(option('generation') ?? 9);
  if (command === 'showdown') {
    console.log(await ingestShowdown(generation));
    return;
  }
  if (command === 'showdown-all') {
    console.log((await ingestAllShowdown()).map(manifest => ({generation: manifest.generation, counts: manifest.counts})));
    return;
  }
  if (command === 'smogon') {
    const snapshot = await ingestSmogon({
      month: required('month'),
      format: required('format'),
      cutoff: Number(required('cutoff')),
    });
    console.log({source: snapshot.source, battles: snapshot.battles, pokemon: snapshot.pokemon.length});
    return;
  }
  if (command === 'smogon-batch') {
    const month = option('month');
    const group = option('group');
    const manifest = option('manifest');
    const results = await ingestSmogonBatch({...(month ? {month} : {}), ...(group ? {group} : {}), ...(manifest ? {manifest} : {})});
    console.log(results);
    if (results.some(result => result.status === 'error')) process.exitCode = 1;
    return;
  }
  if (command === 'build') {
    console.log(await buildDatabase(generation));
    return;
  }
  if (command === 'export-ai') {
    const cutoff=option('cutoff');
    console.log(await exportAi({...(option('generation')?{generation:Number(option('generation'))}:{}),...(option('format')?{format:option('format')!}:{}),...(option('month')?{month:option('month')!}:{}),...(cutoff?{cutoff:Number(cutoff)}:{}),allMechanics:process.argv.includes('--all-mechanics')}));
    return;
  }
  if (command === 'export-knowledge') {
    console.log(await exportCompactKnowledge());
    return;
  }
  if (command === 'sync') {
    await ingestShowdown(generation);
    const snapshot = await ingestSmogon({month: required('month'), format: required('format'), cutoff: Number(required('cutoff'))});
    console.log({source: snapshot.source, battles: snapshot.battles, pokemon: snapshot.pokemon.length});
    console.log(await buildDatabase(generation));
    return;
  }
  throw new Error('Usage: showdown [--generation 9] | showdown-all | smogon ... | smogon-batch --manifest FILE | build | export-ai | export-knowledge | sync ...');
}

main().catch(error => {
  console.error(error instanceof Error ? error.message : error);
  process.exitCode = 1;
});
