export type DistributionKind = 'ability' | 'item' | 'move' | 'spread' | 'tera_type';

export interface MechanicsManifest {
  schemaVersion: number;
  generation: number;
  generatedAt: string;
  source: {name: string; package: string; version: string};
  counts: Record<string, number>;
  files: Record<string, string>;
}

export interface NormalizedDistribution {
  kind: DistributionKind;
  value: string;
  weight: number;
  probability: number;
  detail?: Record<string, unknown>;
}

export interface NormalizedPokemonUsage {
  speciesId: string;
  speciesName: string;
  rawCount: number;
  usage: number;
  distributions: NormalizedDistribution[];
  teammates: Array<{speciesId: string; speciesName: string; rawValue: number}>;
  counters: Array<{speciesId: string; speciesName: string; encounters: number; probability: number; standardError: number; raw: {n: number; p: number; d: number}}>;
}

export type FormatCategory = 'smogon' | 'vgc' | 'national-dex' | 'historical';
export interface FormatConfig {
  id: string;
  showdownId: string;
  generation: number;
  gameType: 'singles' | 'doubles';
  category: FormatCategory;
  defaultCutoff: number;
  level?: number;
  enabled: boolean;
  notes: string;
  startDate?: string;
  endDate?: string;
  aliases?: string[];
  groups: string[];
}

export interface SnapshotTarget {month: string; format: string; cutoff: number}
export interface SnapshotManifest {schemaVersion: number; snapshots: SnapshotTarget[]}

export interface NormalizedStatsSnapshot {
  schemaVersion: number;
  generatedAt: string;
  source: {
    url: string;
    sha256: string;
    month: string;
    format: string;
    cutoff: number;
  };
  battles: number;
  pokemon: NormalizedPokemonUsage[];
}
