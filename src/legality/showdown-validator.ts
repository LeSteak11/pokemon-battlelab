import {Dex,TeamValidator,type PokemonSet} from '@pkmn/sim';
import {Dex as DataDex} from '@pkmn/dex';
import {Generations} from '@pkmn/data';
import type {LegalityResult,LegalityService} from './types.js';
// @pkmn/dex and @pkmn/data expose structurally compatible Dex objects but
// publish distinct overload declarations for mod(); bridge that type-only gap.
const generations=new Generations(DataDex as unknown as ConstructorParameters<typeof Generations>[0]);
const result=(problems:string[]|null):LegalityResult=>({valid:!problems,problems:problems??[]});
export class ShowdownLegalityService implements LegalityService {
  validateSet(formatId:string,set:PokemonSet):LegalityResult {return result(new TeamValidator(formatId).validateSet(set,{}));}
  validateTeam(formatId:string,team:PokemonSet[]):LegalityResult {return result(new TeamValidator(formatId).validateTeam(team));}
  async canLearn(generation:number,speciesId:string,moveId:string):Promise<boolean> {return generations.get(generation).learnsets.canLearn(speciesId,moveId);}
  getLegalMoves(formatId:string,speciesId:string):string[] {
    const validator=new TeamValidator(formatId); const species=validator.dex.species.get(speciesId);
    if(!species.exists)return[];
    const rules=validator.ruleTable;
    return validator.dex.moves.all().filter(move=>move.exists&&!rules.has(`-move:${move.id}`)&&validator.checkCanLearn(move,species)===null).map(move=>move.id).sort();
  }
}
