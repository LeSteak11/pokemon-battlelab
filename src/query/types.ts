export interface SpeciesRecord {generation:number;id:string;name:string;num:number;types:string[];abilities:Record<string,string>;baseStats:Record<string,number>;details:Record<string,unknown>}
export interface MoveRecord {generation:number;id:string;name:string;type:string;category:string;basePower:number;accuracy:number|boolean;priority:number;pp:number;target:string;flags:Record<string,number>;details:Record<string,unknown>}
export interface SnapshotRecord {id:number;month:string;format:string;cutoff:number;battles:number;sourceUrl:string;sourceSha256:string}
export interface UsageRecord {speciesId:string;speciesName:string;rawCount:number;usage:number}
export interface DistributionRecord {value:string;weight:number;probability:number;detail:Record<string,unknown>|null}
export interface TeammateRecord {speciesId:string;speciesName:string;rawValue:number}
export interface CounterRecord {speciesId:string;speciesName:string;encounters:number;probability:number;standardError:number;conservativeScore:number}
