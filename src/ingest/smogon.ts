import {gunzipSync} from 'node:zlib';
import {readFile} from 'node:fs/promises';
import path from 'node:path';
import {z} from 'zod';
import {DATA_SCHEMA_VERSION, paths, SMOGON_STATS_ORIGIN} from '../config.js';
import {ensureDir, sha256, writeBytesAtomic, writeJsonAtomic} from '../lib/fs.js';
import {toId} from '../lib/ids.js';
import type {DistributionKind, NormalizedDistribution, NormalizedStatsSnapshot} from '../types.js';

const numericMap = z.record(z.string(), z.number());
const chaosPokemon = z.object({
  'Raw count': z.number(),
  Abilities: numericMap,
  Items: numericMap,
  Spreads: numericMap,
  Moves: numericMap,
  'Tera Types': numericMap.optional().default({}),
  usage: z.number(),
}).passthrough();
const chaosFile = z.object({
  info: z.object({
    metagame: z.string(),
    cutoff: z.number(),
    'number of battles': z.number(),
  }).passthrough(),
  data: z.record(z.string(), chaosPokemon),
});

export interface SmogonTarget {month: string; format: string; cutoff: number}

function distributions(kind: DistributionKind, values: Record<string, number>): NormalizedDistribution[] {
  const positive = Object.entries(values).filter(([, weight]) => Number.isFinite(weight) && weight > 0);
  const total = positive.reduce((sum, [, weight]) => sum + weight, 0);
  return positive.map(([value, weight]) => {
    const result: NormalizedDistribution = {kind, value: toId(value), weight, probability: weight / total};
    if (kind === 'spread') {
      const [nature, evText] = value.split(':');
      const evs = evText?.split('/').map(Number);
      result.value = value;
      result.detail = {nature, evs};
    }
    return result;
  }).sort((a, b) => b.probability - a.probability || a.value.localeCompare(b.value));
}

async function fetchWithRetry(url: string, attempts = 3): Promise<Uint8Array> {
  let lastError: unknown;
  for (let attempt = 1; attempt <= attempts; attempt++) {
    try {
      const response = await fetch(url, {headers: {'user-agent': 'pokemon-battlelab/0.1'}});
      if (!response.ok) throw new Error(`${response.status} ${response.statusText}`);
      return new Uint8Array(await response.arrayBuffer());
    } catch (error) {
      lastError = error;
      if (attempt < attempts) await new Promise(resolve => setTimeout(resolve, attempt * 500));
    }
  }
  throw new Error(`Unable to download ${url}: ${String(lastError)}`);
}

export async function ingestSmogon(target: SmogonTarget): Promise<NormalizedStatsSnapshot> {
  if (!/^\d{4}-(0[1-9]|1[0-2])$/.test(target.month)) throw new Error('Month must be YYYY-MM');
  if (!/^[a-z0-9]+$/.test(target.format)) throw new Error('Format must be a Showdown format ID');
  if (!Number.isInteger(target.cutoff) || target.cutoff < 0) throw new Error('Cutoff must be a non-negative integer');

  const basename = `${target.format}-${target.cutoff}.json.gz`;
  const url = `${SMOGON_STATS_ORIGIN}/${target.month}/chaos/${basename}`;
  const rawDir = path.join(paths.raw, 'smogon', target.month, 'chaos');
  const rawFile = path.join(rawDir, basename);
  await ensureDir(rawDir);

  let compressed: Uint8Array;
  let downloaded = false;
  try {
    compressed = new Uint8Array(await readFile(rawFile));
  } catch (error) {
    if ((error as NodeJS.ErrnoException).code !== 'ENOENT') throw error;
    compressed = await fetchWithRetry(url);
    downloaded = true;
  }

  const digest = sha256(compressed);
  const parsed = chaosFile.parse(JSON.parse(gunzipSync(compressed).toString('utf8')));
  if (parsed.info.metagame !== target.format || parsed.info.cutoff !== target.cutoff) {
    throw new Error(`Snapshot metadata does not match requested target ${target.format}@${target.cutoff}`);
  }
  if (downloaded) await writeBytesAtomic(rawFile, compressed);

  const pokemon = Object.entries(parsed.data).map(([speciesName, data]) => ({
    speciesId: toId(speciesName),
    speciesName,
    rawCount: data['Raw count'],
    usage: data.usage,
    distributions: [
      ...distributions('ability', data.Abilities),
      ...distributions('item', data.Items),
      ...distributions('move', data.Moves),
      ...distributions('spread', data.Spreads),
      ...distributions('tera_type', data['Tera Types']),
    ],
  })).sort((a, b) => b.usage - a.usage || a.speciesId.localeCompare(b.speciesId));

  const snapshot: NormalizedStatsSnapshot = {
    schemaVersion: DATA_SCHEMA_VERSION,
    generatedAt: new Date().toISOString(),
    source: {url, sha256: digest, ...target},
    battles: parsed.info['number of battles'],
    pokemon,
  };
  const output = path.join(paths.normalized, 'smogon', target.month, `${target.format}-${target.cutoff}.json`);
  await writeJsonAtomic(output, snapshot);
  return snapshot;
}
