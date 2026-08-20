import type {PokemonSet} from '@pkmn/sim';
export interface LegalityResult {valid:boolean;problems:string[]}
export interface LegalityService {
  validateSet(formatId:string,set:PokemonSet):LegalityResult;
  validateTeam(formatId:string,team:PokemonSet[]):LegalityResult;
  canLearn(generation:number,speciesId:string,moveId:string):Promise<boolean>;
  getLegalMoves(formatId:string,speciesId:string):string[];
}
export type {PokemonSet};
