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
}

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
