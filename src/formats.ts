import {readFile} from 'node:fs/promises';
import {z} from 'zod';
import {paths} from './config.js';
import type {FormatConfig} from './types.js';

const entry = z.object({
  id: z.string().regex(/^[a-z0-9]+$/), showdownId: z.string().regex(/^[a-z0-9]+$/),
  generation: z.number().int().min(1).max(9), gameType: z.enum(['singles', 'doubles']),
  category: z.enum(['smogon', 'vgc', 'national-dex', 'historical']), defaultCutoff: z.number().int().nonnegative(),
  level: z.number().int().positive().optional(), enabled: z.boolean(), notes: z.string(),
  startDate: z.string().optional(), endDate: z.string().optional(), aliases: z.array(z.string()).optional(), groups: z.array(z.string()),
});
const registry = z.object({schemaVersion: z.number().int(), formats: z.array(entry)});

export async function loadFormats(): Promise<FormatConfig[]> {
  const parsed = registry.parse(JSON.parse(await readFile(paths.formats, 'utf8')));
  const ids = new Set<string>();
  for (const format of parsed.formats) {
    if (ids.has(format.id)) throw new Error(`Duplicate format ID: ${format.id}`);
    ids.add(format.id);
  }
  return parsed.formats as FormatConfig[];
}

export async function resolveFormat(idOrAlias: string): Promise<FormatConfig> {
  const found = (await loadFormats()).find(format => format.id === idOrAlias || format.showdownId === idOrAlias || format.aliases?.includes(idOrAlias));
  if (!found) throw new Error(`Format is not registered: ${idOrAlias}`);
  return found;
}
