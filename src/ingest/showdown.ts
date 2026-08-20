import {readFile} from 'node:fs/promises';
import path from 'node:path';
import {Dex} from '@pkmn/dex';
import {DATA_SCHEMA_VERSION, paths} from '../config.js';
import {writeJsonAtomic} from '../lib/fs.js';
import type {MechanicsManifest} from '../types.js';

type JsonRecord = Record<string, unknown>;

export function isAvailableInGeneration(entry: {exists:boolean;gen?:number;isNonstandard?:unknown}, generation:number): boolean {
  return entry.exists && (entry.gen === undefined || entry.gen <= generation) && entry.isNonstandard !== 'Future';
}
export function abilitiesForGeneration<T extends object>(abilities:T,generation:number):T|Record<string,never>{return generation<3?{}:abilities;}

function plain<T>(value: T): T {
  return JSON.parse(JSON.stringify(value)) as T;
}

export async function ingestShowdown(generation = 9): Promise<MechanicsManifest> {
  if (!Number.isInteger(generation) || generation < 1 || generation > 9) {
    throw new Error(`Unsupported generation: ${generation}`);
  }

  const dex = Dex.forGen(generation);
  const output = path.join(paths.normalized, 'mechanics', `gen${generation}`);
  const available = (entry: {exists:boolean;gen?:number;isNonstandard?:unknown}): boolean => isAvailableInGeneration(entry,generation);
  const species = dex.species.all().filter(available).map(entry => ({
    id: entry.id,
    name: entry.name,
    num: entry.num,
    gen: entry.gen,
    baseSpecies: entry.baseSpecies,
    forme: entry.forme,
    types: entry.types,
    abilities: abilitiesForGeneration(entry.abilities,generation),
    baseStats: entry.baseStats,
    weightkg: entry.weightkg,
    prevo: entry.prevo || null,
    evos: entry.evos ?? [],
    eggGroups: entry.eggGroups,
    tier: entry.tier,
    doublesTier: entry.doublesTier,
    natDexTier: entry.natDexTier,
    isNonstandard: entry.isNonstandard,
  }));
  // Typed Hidden Power variants intentionally share Move#id, while the raw table
  // keys are unique. Preserve those canonical lookup keys for database identity.
  const moves = Object.keys(dex.data.Moves).map(id => ({...plain(dex.moves.get(id)), id})).filter(available);
  const items = dex.items.all().filter(available).map(entry => plain(entry));
  const abilities = generation < 3 ? [] : dex.abilities.all().filter(available).map(entry => plain(entry));
  const types = dex.types.all().filter(available).map(entry => plain(entry));
  const conditions = Object.entries(dex.data.Conditions).map(([id, value]) => ({id, ...plain(value)}));
  const natures = generation < 3 ? [] : dex.natures.all().filter(available).map(entry => plain(entry));

  const learnsets: JsonRecord[] = [];
  for (const entry of species) {
    const learnset = await dex.learnsets.get(entry.id);
    if (!learnset.exists || !learnset.learnset) continue;
    learnsets.push({
      speciesId: entry.id,
      moves: plain(learnset.learnset),
      eventOnly: learnset.eventOnly,
      eventData: plain(learnset.eventData ?? []),
      encounters: plain(learnset.encounters ?? []),
    });
  }

  const datasets: Record<string, unknown[]> = {species, moves, items, abilities, types, conditions, natures, learnsets};
  const files: Record<string, string> = {};
  const counts: Record<string, number> = {};
  for (const [name, data] of Object.entries(datasets)) {
    const filename = `${name}.json`;
    await writeJsonAtomic(path.join(output, filename), data);
    files[name] = filename;
    counts[name] = data.length;
  }

  const packageJson = JSON.parse(
    await readFile(path.join(paths.root, 'node_modules', '@pkmn', 'dex', 'package.json'), 'utf8'),
  ) as {version: string};
  const manifest: MechanicsManifest = {
    schemaVersion: DATA_SCHEMA_VERSION,
    generation,
    generatedAt: new Date().toISOString(),
    source: {name: 'Pokemon Showdown via @pkmn/dex', package: '@pkmn/dex', version: packageJson.version},
    counts,
    files,
  };
  await writeJsonAtomic(path.join(output, 'manifest.json'), manifest);
  return manifest;
}

export async function ingestAllShowdown(): Promise<MechanicsManifest[]> {
  const manifests: MechanicsManifest[] = [];
  for (let generation = 1; generation <= 9; generation++) manifests.push(await ingestShowdown(generation));
  return manifests;
}
