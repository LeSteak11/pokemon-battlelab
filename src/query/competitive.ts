import type {DistributionKind} from '../types.js';
import type {ReadonlyDatabase} from './database.js';
import type {CounterRecord,DistributionRecord,SnapshotRecord,TeammateRecord,UsageRecord} from './types.js';
type Row=Record<string,any>;
export class CompetitiveQuery {
  private snapshot; private usage; private dist; private mates; private counters;
  constructor(database:ReadonlyDatabase) {
    this.snapshot=database.db.prepare('SELECT * FROM stat_snapshots WHERE month=? AND format=? AND cutoff=?');
    this.usage=database.db.prepare('SELECT species_id,species_name,raw_count,usage FROM pokemon_usage WHERE snapshot_id=? ORDER BY usage DESC LIMIT ?');
    this.dist=database.db.prepare('SELECT value,weight,probability,detail_json FROM set_distributions WHERE snapshot_id=? AND species_id=? AND kind=? ORDER BY probability DESC LIMIT ?');
    this.mates=database.db.prepare('SELECT teammate_id,teammate_name,raw_value FROM teammate_associations WHERE snapshot_id=? AND species_id=? ORDER BY raw_value DESC LIMIT ?');
    this.counters=database.db.prepare('SELECT counter_id,counter_name,encounters,probability,standard_error FROM counter_matchups WHERE snapshot_id=? AND species_id=? ORDER BY probability-4*standard_error DESC LIMIT ?');
  }
  getSnapshot(month:string,format:string,cutoff:number):SnapshotRecord|null {const r=this.snapshot.get(month,format,cutoff) as Row|undefined;return r?{id:r.id,month:r.month,format:r.format,cutoff:r.cutoff,battles:r.battles,sourceUrl:r.source_url,sourceSha256:r.source_sha256}:null;}
  getUsageRanking(snapshot:number|SnapshotRecord,limit=50):UsageRecord[]{return(this.usage.all(typeof snapshot==='number'?snapshot:snapshot.id,limit) as Row[]).map(r=>({speciesId:r.species_id,speciesName:r.species_name,rawCount:r.raw_count,usage:r.usage}));}
  getDistribution(snapshot:number|SnapshotRecord,speciesId:string,kind:DistributionKind,limit=10):DistributionRecord[]{return(this.dist.all(typeof snapshot==='number'?snapshot:snapshot.id,speciesId,kind,limit) as Row[]).map(r=>({value:r.value,weight:r.weight,probability:r.probability,detail:r.detail_json?JSON.parse(r.detail_json):null}));}
  getTopItems(s:number|SnapshotRecord,p:string,l=10){return this.getDistribution(s,p,'item',l)} getTopMoves(s:number|SnapshotRecord,p:string,l=10){return this.getDistribution(s,p,'move',l)} getTopAbilities(s:number|SnapshotRecord,p:string,l=10){return this.getDistribution(s,p,'ability',l)} getTopSpreads(s:number|SnapshotRecord,p:string,l=10){return this.getDistribution(s,p,'spread',l)} getTopTeraTypes(s:number|SnapshotRecord,p:string,l=10){return this.getDistribution(s,p,'tera_type',l)}
  getTeammates(snapshot:number|SnapshotRecord,speciesId:string,limit=10):TeammateRecord[]{return(this.mates.all(typeof snapshot==='number'?snapshot:snapshot.id,speciesId,limit) as Row[]).map(r=>({speciesId:r.teammate_id,speciesName:r.teammate_name,rawValue:r.raw_value}));}
  getCounters(snapshot:number|SnapshotRecord,speciesId:string,limit=10):CounterRecord[]{return(this.counters.all(typeof snapshot==='number'?snapshot:snapshot.id,speciesId,limit) as Row[]).map(r=>({speciesId:r.counter_id,speciesName:r.counter_name,encounters:r.encounters,probability:r.probability,standardError:r.standard_error,conservativeScore:r.probability-4*r.standard_error}));}
}
