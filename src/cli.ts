import {buildDatabase} from './db/build.js';
import {ingestShowdown} from './ingest/showdown.js';
import {ingestSmogon} from './ingest/smogon.js';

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
  if (command === 'smogon') {
    const snapshot = await ingestSmogon({
      month: required('month'),
      format: required('format'),
      cutoff: Number(required('cutoff')),
    });
    console.log({source: snapshot.source, battles: snapshot.battles, pokemon: snapshot.pokemon.length});
    return;
  }
  if (command === 'build') {
    console.log(await buildDatabase(generation));
    return;
  }
  if (command === 'sync') {
    await ingestShowdown(generation);
    const snapshot = await ingestSmogon({month: required('month'), format: required('format'), cutoff: Number(required('cutoff'))});
    console.log({source: snapshot.source, battles: snapshot.battles, pokemon: snapshot.pokemon.length});
    console.log(await buildDatabase(generation));
    return;
  }
  throw new Error('Usage: showdown [--generation 9] | smogon --month YYYY-MM --format gen9ou --cutoff 1695 | build | sync ...');
}

main().catch(error => {
  console.error(error instanceof Error ? error.message : error);
  process.exitCode = 1;
});
