import test from 'node:test';
import assert from 'node:assert/strict';
import {readFile} from 'node:fs/promises';
import {generateLayout} from './generate-layout.mjs';
test('real path tangents and full width avoid every opening; each floor stays connected',async()=>{
 const recipe=JSON.parse(await readFile(new URL('./layout-recipe.json',import.meta.url)));
 for(const seed of ['0000000000000001','0000000000000002']){
 const layout=await generateLayout(seed,recipe);
 const cuts=layout.layout.filter(o=>o.op==='cutSlab').map(op=>{const region=recipe.regions.find(r=>op.candidateId.startsWith(r.id+'/'));return {floor:op.candidateId.split('/').at(-1),bounds:region.bounds};});
 const vectors={east:[1,0],west:[-1,0],south:[0,1],north:[0,-1]};
 for(const edge of layout.connections){
 const points=edge.path,[a,b]=edge.sockets;
 for(const [delta,want] of [[[points[1][0]-points[0][0],points[1][1]-points[0][1]],vectors[a.facing]],[[points.at(-2)[0]-points.at(-1)[0],points.at(-2)[1]-points.at(-1)[1]],vectors[b.facing]]]){
 assert.equal(Math.sign(delta[0]),want[0]);assert.equal(Math.sign(delta[1]),want[1]);
 }
 for(let i=1;i<points.length;i++){
 const a=points[i-1],b=points[i];assert.ok(a[0]===b[0]||a[1]===b[1]);
 const box=[Math.min(a[0],b[0])-1,Math.min(a[1],b[1])-1,Math.max(a[0],b[0])+1,Math.max(a[1],b[1])+1];
 assert.ok(box[0]>=0&&box[1]>=0&&box[2]<=96&&box[3]<=96);
 for(const cut of cuts.filter(c=>c.floor===edge.floorId)){const r=cut.bounds;assert.ok(!(box[0]<r[2]&&box[2]>r[0]&&box[1]<r[3]&&box[3]>r[1]));}
 }
 }
 for(let n=0;n<6;n++){
 const rooms=layout.rooms.filter(r=>r.floorId===`F${n}`),seen=new Set([rooms[0].id]);
 for(let i=0;i<16;i++)for(const edge of layout.connections.filter(e=>e.floorId===`F${n}`)){const [a,b]=edge.socketRefs.map(x=>x.slice(0,x.lastIndexOf('/')));if(seen.has(a)||seen.has(b)){seen.add(a);seen.add(b);}}
 assert.equal(seen.size,16);
 }
 }
});
