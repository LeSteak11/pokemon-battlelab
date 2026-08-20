import path from 'node:path';
import {fileURLToPath} from 'node:url';

const ROOT = path.resolve(path.dirname(fileURLToPath(import.meta.url)), '..');

export const paths = {
  root: ROOT,
  data: path.join(ROOT, 'data'),
  raw: path.join(ROOT, 'data', 'raw'),
  normalized: path.join(ROOT, 'data', 'normalized'),
  database: path.join(ROOT, 'data', 'battlelab.sqlite'),
  formats: path.join(ROOT, 'config', 'formats.json'),
  aiExports: path.join(ROOT, 'data', 'exports', 'ai'),
} as const;

export const SMOGON_STATS_ORIGIN = 'https://www.smogon.com/stats';
export const DATA_SCHEMA_VERSION = 2;
export const AI_EXPORT_SCHEMA_VERSION = 1;
