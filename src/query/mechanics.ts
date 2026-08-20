import type {ReadonlyDatabase} from './database.js';
import type {MoveRecord,SpeciesRecord} from './types.js';

type Row=Record<string,any>;
const parse=<T>(value:string):T=>JSON.parse(value) as T;
export class MechanicsQuery {
  private species; private move; private sources; private legalMoves;
  constructor(database:ReadonlyDatabase) {
    this.species=database.db.prepare('SELECT * FROM species WHERE generation=? AND id=?');
    this.move=database.db.prepare('SELECT * FROM moves WHERE generation=? AND id=?');
    this.sources=database.db.prepare('SELECT source FROM learnset_sources WHERE generation=? AND species_id=? AND move_id=? ORDER BY source');
    this.legalMoves=database.db.prepare('SELECT DISTINCT move_id FROM learnset_sources WHERE generation=? AND species_id=? ORDER BY move_id');
  }
  getSpecies(generation:number,id:string):SpeciesRecord|null { const r=this.species.get(generation,id) as Row|undefined; return r?{generation:r.generation,id:r.id,name:r.name,num:r.num,types:parse(r.types_json),abilities:parse(r.abilities_json),baseStats:parse(r.base_stats_json),details:parse(r.details_json)}:null; }
  getMove(generation:number,id:string):MoveRecord|null { const r=this.move.get(generation,id) as Row|undefined; return r?{generation:r.generation,id:r.id,name:r.name,type:r.type,category:r.category,basePower:r.base_power,accuracy:parse(r.accuracy_json),priority:r.priority,pp:r.pp,target:r.target,flags:parse(r.flags_json),details:parse(r.details_json)}:null; }
  getLearnsetSources(generation:number,speciesId:string,moveId:string):string[] { return (this.sources.all(generation,speciesId,moveId) as Array<{source:string}>).map(r=>r.source); }
  getCandidateMoves(generation:number,speciesId:string):string[] { return (this.legalMoves.all(generation,speciesId) as Array<{move_id:string}>).map(r=>r.move_id); }
}
