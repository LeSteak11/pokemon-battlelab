import {performance} from 'node:perf_hooks';
import os from 'node:os';
import {CompetitiveQuery,MechanicsQuery,ReadonlyDatabase} from './query/index.js';

const database=new ReadonlyDatabase(); const mechanics=new MechanicsQuery(database); const competitive=new CompetitiveQuery(database);
const snapshot=competitive.getSnapshot('2026-07','gen9ou',1695);
const operations=[
  ['species',()=>mechanics.getSpecies(9,'greattusk')],['move',()=>mechanics.getMove(9,'earthquake')],
  ['learnset',()=>mechanics.getLearnsetSources(9,'greattusk','earthquake')],
  ['distribution',()=>snapshot&&competitive.getTopMoves(snapshot,'greattusk',10)],
] as const;
const iterations=20_000,warmup=1_000;
const results=[];
for(const [name,fn] of operations){for(let i=0;i<warmup;i++)fn();const samples:number[]=[];for(let i=0;i<iterations;i++){const start=performance.now();fn();samples.push((performance.now()-start)*1000);}samples.sort((a,b)=>a-b);const average=samples.reduce((a,b)=>a+b,0)/samples.length;const q=(p:number)=>samples[Math.floor((samples.length-1)*p)]!;results.push({name,unit:'microseconds',iterations,average:Number(average.toFixed(3)),p50:Number(q(.5).toFixed(3)),p95:Number(q(.95).toFixed(3)),p99:Number(q(.99).toFixed(3))});}
console.log(JSON.stringify({environment:{node:process.version,platform:`${os.platform()} ${os.release()} ${os.arch()}`,cpu:os.cpus()[0]?.model,memoryGiB:Number((os.totalmem()/2**30).toFixed(1))},methodology:{warmup,iterations,clock:'performance.now',note:'Single-process warm-cache point lookups; results are environment-specific.'},results},null,2));database.close();
