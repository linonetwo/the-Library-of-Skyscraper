import test from 'node:test';
import assert from 'node:assert/strict';
import {macroLayoutCandidates,adjacentSocketCandidates} from './macroLayoutCandidates.ts';
test('96 rooms in six floors retain central opening and legal facing corridor pairs',()=>{
 const all=macroLayoutCandidates({roomWidths:[12,14],roomDepthCells:12});
 const rooms=all.filter(c=>c.op==='stampRoom'&&c.prefabId==='room-12x12');
 assert.equal(rooms.length,96);
 for(const room of rooms){const [x,y,x2,y2]=room.bounds;assert.ok(x>=0&&y>=0&&x2<=96&&y2<=96);assert.ok(!(x<56&&x2>40&&y<56&&y2>40));}
 const links=adjacentSocketCandidates(rooms);assert.equal(links.length,120);
 for(const link of links){const [a,b]=link.sockets;assert.equal(a.z,b.z);assert.ok(a.facing==='east'&&b.facing==='west'||a.facing==='south'&&b.facing==='north');assert.equal(link.socketRefs.length,2);}
 assert.equal(all.filter(c=>c.op==='placeStartSector').length,2);
 assert.notDeepEqual(macroLayoutCandidates({roomWidths:[12],roomDepthCells:12}),all);
});
import {generateLayout} from './generate-layout.mjs';
import {readFile} from 'node:fs/promises';
test('actual macro/layout sources reproduce seed and change spatial configuration',async()=>{
 const recipe=JSON.parse(await readFile(new URL('./layout-recipe.json',import.meta.url)));
 const a=await generateLayout('0000000000000001',recipe),again=await generateLayout('0000000000000001',recipe),b=await generateLayout('0000000000000002',recipe);
 assert.deepEqual(a,again);assert.notDeepEqual(a.rooms.map(r=>r.bounds),b.rooms.map(r=>r.bounds));assert.notDeepEqual(a.connections.map(c=>c.sockets),b.connections.map(c=>c.sockets));
 assert.notEqual(a.macro.find(o=>o.key==='seat-0').candidateId,a.macro.find(o=>o.key==='seat-1').candidateId);
 for(const floor of Array.from({length:6},(_,n)=>`F${n}`)){
  const rooms=a.rooms.filter(r=>r.floorId===floor);const visited=new Set([rooms[0].id]);
  for(let i=0;i<rooms.length;i++)for(const edge of a.connections.filter(c=>c.floorId===floor)){const [x,y]=edge.socketRefs.map(ref=>ref.slice(0,ref.lastIndexOf('/')));if(visited.has(x)||visited.has(y)){visited.add(x);visited.add(y);}}
  assert.equal(visited.size,16);
 }
});
test('proposal openings and seat refs resolve actual selected candidates; local identity is stable',async()=>{
 const recipe=JSON.parse(await readFile(new URL('./layout-recipe.json',import.meta.url)));
 const proposal=await generateLayout('0000000000000001',recipe);
 const candidates=macroLayoutCandidates(recipe);
 for(const [entries,ops] of [[proposal.openings,proposal.layout.filter(o=>o.op==='cutSlab')],[proposal.seats,proposal.macro.filter(o=>o.op==='placeStartSector')]]){
 assert.equal(entries.length,ops.length);
 for(const entry of entries){const op=ops.find(o=>o.key===entry.operationKey);assert.equal(entry.candidateId,op.candidateId);const c=candidates.find(c=>c.id===op.candidateId);assert.equal(entry.floorId,c.floorId);assert.deepEqual(entry.bounds,c.bounds);assert.equal(entry.id,c.id);assert.equal('footPoint' in entry,false);}
 }
 assert.deepEqual(proposal.seats.map(s=>s.seatRef),['seat-0','seat-1']);
 assert.equal(proposal.authoringIdentity.visibility,'local-authoring-only');
 const reordered=Object.fromEntries(Object.entries(recipe).reverse());
 assert.deepEqual((await generateLayout('0000000000000001',reordered)).authoringIdentity,proposal.authoringIdentity);
 assert.notEqual((await generateLayout('0000000000000001',{...recipe,version:2})).authoringIdentity.recipeHash,proposal.authoringIdentity.recipeHash);
});
