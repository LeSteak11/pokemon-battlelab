import {gunzipSync} from 'node:zlib';
import {readFile} from 'node:fs/promises';
import path from 'node:path';
import {z} from 'zod';
import {DATA_SCHEMA_VERSION, paths, SMOGON_STATS_ORIGIN} from '../config.js';
import {ensureDir, sha256, writeBytesAtomic, writeJsonAtomic} from '../lib/fs.js';
import {toId} from '../lib/ids.js';
import type {DistributionKind, NormalizedDistribution, NormalizedStatsSnapshot} from '../types.js';
import {loadFormats, resolveFormat} from '../formats.js';

const numericMap = z.record(z.string(), z.number());
const chaosPokemon = z.object({
  'Raw count': z.number(),
  Abilities: numericMap,
  Items: numericMap,
  Spreads: numericMap,
  Moves: numericMap,
  'Tera Types': numericMap.optional().default({}),
  usage: z.number(),
  Teammates: numericMap.optional().default({}),
  'Checks and Counters': z.record(z.string(), z.object({n: z.number(), p: z.number(), d: z.number()})).optional().default({}),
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
export interface BatchResult {target: SmogonTarget; status: 'ok' | 'unavailable' | 'error'; message?: string}

export function normalizeDistributions(kind: DistributionKind, values: Record<string, number>): NormalizedDistribution[] {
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

export function validateChaosBytes(bytes: Uint8Array, target: SmogonTarget): void {
  const parsed = chaosFile.parse(JSON.parse(gunzipSync(bytes).toString('utf8')));
  if (parsed.info.metagame !== target.format || parsed.info.cutoff !== target.cutoff) throw new Error('Snapshot metadata does not match requested target');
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
  await writeJsonAtomic(`${rawFile}.source.json`, {url, sha256: digest, bytes: compressed.byteLength, ...target});

  const pokemon = Object.entries(parsed.data).map(([speciesName, data]) => ({
    speciesId: toId(speciesName),
    speciesName,
    rawCount: data['Raw count'],
    usage: data.usage,
    distributions: [
      ...normalizeDistributions('ability', data.Abilities),
      ...normalizeDistributions('item', data.Items),
      ...normalizeDistributions('move', data.Moves),
      ...normalizeDistributions('spread', data.Spreads),
      ...normalizeDistributions('tera_type', data['Tera Types']),
    ],
    // Upstream teammate numbers are signed/weighted association values, not a
    // probability distribution. Preserve them without normalization.
    teammates: Object.entries(data.Teammates).map(([name, rawValue]) => ({speciesId: toId(name), speciesName: name, rawValue}))
      .sort((a, b) => b.rawValue - a.rawValue || a.speciesId.localeCompare(b.speciesId)),
    // n is the weighted encounter count, p is the observed KO-or-forced-switch
    // fraction, and d=sqrt(p*(1-p)/n) in Smogon's usage-stats generator.
    counters: Object.entries(data['Checks and Counters']).map(([name, raw]) => ({
      speciesId: toId(name), speciesName: name, encounters: raw.n, probability: raw.p, standardError: raw.d, raw,
    })).sort((a, b) => (b.probability - 4 * b.standardError) - (a.probability - 4 * a.standardError)),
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

export async function ingestSmogonBatch(options: {month?: string; group?: string; manifest?: string}): Promise<BatchResult[]> {
  let targets: SmogonTarget[];
  if (options.manifest) {
    const value = JSON.parse(await readFile(path.resolve(paths.root, options.manifest), 'utf8')) as {snapshots?: SmogonTarget[]};
    if (!Array.isArray(value.snapshots)) throw new Error('Snapshot manifest must contain a snapshots array');
    targets = value.snapshots;
  } else {
    if (!options.month || !options.group) throw new Error('Batch requires --manifest or both --month and --group');
    targets = (await loadFormats()).filter(format => format.enabled && format.groups.includes(options.group!))
      .map(format => ({month: options.month!, format: format.showdownId, cutoff: format.defaultCutoff}));
  }
  const results: BatchResult[] = [];
  for (const target of targets) {
    await resolveFormat(target.format);
    try {
      await ingestSmogon(target);
      results.push({target, status: 'ok'});
    } catch (error) {
      const message = error instanceof Error ? error.message : String(error);
      const unavailable = /\b(404|403)\b/.test(message);
      results.push({target, status: unavailable ? 'unavailable' : 'error', message});
    }
  }
  return results;
}
