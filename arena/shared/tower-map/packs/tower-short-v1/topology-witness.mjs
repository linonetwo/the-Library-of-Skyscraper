import {generateLayout} from './generate-layout.mjs';
import {readFile,writeFile} from 'node:fs/promises';
import {fileURLToPath} from 'node:url';
export const semantic=id=>id.split('/').slice(0,2).join('/');
export function witness(proposal){
 const edges=proposal.connections.map(c=>c.socketRefs.map(semantic).sort());
 const graph=new Map();for(const [a,b] of edges){graph.set(a,[...(graph.get(a)??[]),b]);graph.set(b,[...(graph.get(b)??[]),a]);}
 const from='F0/room-0',to='F0/room-15',queue=[[from]],seen=new Set([from]);
 while(queue.length){const path=queue.shift();if(path.at(-1)===to)return {anchors:{from,to},route:path,edges:edges.map(e=>e.join(' ↔ ')).sort()};for(const next of (graph.get(path.at(-1))??[]).sort()){if(!seen.has(next)){seen.add(next);queue.push([...path,next]);}}}
 throw new Error('No anchor route');
}
export async function compare(){const recipe=JSON.parse(await readFile(new URL('./layout-recipe.json',import.meta.url)));const a=await generateLayout('0000000000000001',recipe),b=await generateLayout('0000000000000002',recipe);const x=witness(a),y=witness(b);return {status:'proposal-topology-only',seed1:x,seed2:y,onlySeed1:x.edges.filter(e=>!y.edges.includes(e)),onlySeed2:y.edges.filter(e=>!x.edges.includes(e))};}
if(process.argv[1]===fileURLToPath(import.meta.url))await writeFile(process.argv[2]??'/tmp/topology-witness.json',JSON.stringify(await compare(),null,2)+'\n');
