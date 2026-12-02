import {crossFloorProposals} from './crossFloorProposals.mjs';
/** Local authoring preview: executes actual TS sources, NOT authority generateMap/baking. */
import {createHash} from 'node:crypto';
import {readFile,writeFile} from 'node:fs/promises';
import {fileURLToPath} from 'node:url';
import {macroLayoutCandidates,adjacentSocketCandidates} from './macroLayoutCandidates.ts';
import {build} from '../../../../script-toolchain/node_modules/esbuild/lib/main.js';
const canonical=value=>Array.isArray(value)?value.map(canonical):value&&typeof value==='object'?Object.fromEntries(Object.keys(value).sort().map(key=>[key,canonical(value[key])])):value;
const root=new URL('./',import.meta.url);
export async function generateLayout(seed,recipe){
 if(!/^[0-9a-f]{16}$/.test(seed))throw new Error('Expected private 16-digit hex seed');
 const candidates=macroLayoutCandidates(recipe);
 const load=async name=>{const result=await build({entryPoints:[fileURLToPath(new URL(`rules/${name}.ts`,root))],bundle:true,write:false,format:'esm',platform:'node'});return import('data:text/javascript;base64,'+Buffer.from(result.outputFiles[0].text).toString('base64'));};
 const context=(stage,entries)=>{const counters=new Map();return {stage,volumes:{byTag:()=>[]},candidates:{byOp:op=>entries.filter(c=>c.op===op)},rng:stream=>({int(lo,hi){if(!Number.isInteger(lo)||hi<=lo)throw new Error('Invalid interval');const span=hi-lo,limit=2**32-(2**32%span);let word;do{const n=counters.get(stream)??0;counters.set(stream,n+1);word=createHash('sha256').update(JSON.stringify([seed,stage,stage,'tower-short-v1',0,stream,n])).digest().readUInt32BE();}while(word>=limit);return lo+word%span;}})};};
 const macro=(await load('macro')).generate(context('macro',candidates));
 const layoutModule=await load('layout');
 const roomOps=layoutModule.generate(context('layout',candidates));
 const selected=roomOps.filter(o=>o.op==='stampRoom').map(o=>candidates.find(c=>c.id===o.candidateId));
 const links=adjacentSocketCandidates(selected,candidates.filter(c=>c.op==='cutSlab'));
 const layout=layoutModule.generate(context('layout',[...candidates,...links]));
 const resolve=(op)=>{const candidate=candidates.find(c=>c.id===op.candidateId&&c.op===op.op);if(!candidate)throw new Error(`Unresolved operation ${op.key}`);return {id:candidate.id,operationKey:op.key,candidateId:op.candidateId,floorId:candidate.floorId,bounds:candidate.bounds};};
 const openings=layout.filter(op=>op.op==='cutSlab').map(resolve);
 const seats=macro.filter(op=>op.op==='placeStartSector').map(op=>({seatRef:op.key,...resolve(op)}));
 const authoringIdentity={visibility:'local-authoring-only',seedHex:seed,recipeHash:createHash('sha256').update(JSON.stringify(canonical(recipe))).digest('hex'),recipeVersion:recipe.version};
 const proposal={authoringIdentity,openings,seats,status:'authoring-layout-proposal-not-baked',floors:recipe.floors,macro,layout,rooms:selected,connections:layout.filter(o=>o.op==='connectSockets').map(o=>links.find(c=>c.id===o.candidateId)),regions:candidates.filter(c=>c.op==='reserveVolume'),validation:{authorityBake:'not-run',fairness:'not-verified',crossFloorTraversal:'proposal-only-not-baked'}};
 return {...proposal,crossFloor:crossFloorProposals(proposal)};
}
if(process.argv[1]===fileURLToPath(import.meta.url)){
 const recipe=JSON.parse(await readFile(new URL('layout-recipe.json',root),'utf8'));
 const result=await generateLayout(process.argv[2]??'0000000000000001',recipe);
 await writeFile(process.argv[3]??'/tmp/tower-layout-proposal.json',JSON.stringify(result,null,2)+'\n');
}
