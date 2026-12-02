import test from 'node:test';import assert from 'node:assert/strict';import {readFile} from 'node:fs/promises';import {generateLayout} from './generate-layout.mjs';
test('two seeds: ten stairs retain boundary socket identity and supported standing corners in both directions',async()=>{
 const recipe=JSON.parse(await readFile(new URL('./layout-recipe.json',import.meta.url)));
 for(const seed of ['0000000000000001','0000000000000002']){
 const proposal=await generateLayout(seed,recipe);assert.equal(proposal.crossFloor.connections.length,10);
 for(const c of proposal.crossFloor.connections){
 for(const end of [c.from,c.to]){
 const room=proposal.rooms.find(r=>r.id===end.roomId),socket=room.sockets.find(s=>s.id===end.socketId);
 assert.equal(socket.facing,end.facing);assert.deepEqual(end.boundaryAnchorMilli,{x:socket.x*1000,y:socket.y*1000,z:socket.z});
 const p=end.positionMilli;assert.equal(p.x,end.boundaryAnchorMilli.x);assert.equal(p.y,end.boundaryAnchorMilli.y+(end.facing==='north'?1000:-1000));
 const [u0,v0,u1,v1]=room.bounds;
 for(const dx of [-300,300])for(const dy of [-300,300]){assert.ok(p.x+dx>=u0*1000-500&&p.x+dx<u1*1000-500);assert.ok(p.y+dy>=v0*1000-500&&p.y+dy<v1*1000-500);assert.equal(p.z,socket.z);}
 }
 for(const line of [c.centerlineMilli,[...c.centerlineMilli].reverse()]){
 const end=line===c.centerlineMilli?c.from:c.to;const d=line[1].y-line[0].y;assert.equal(Math.sign(d),end.facing==='north'?-1:1);assert.equal(line[1].x,line[0].x);assert.deepEqual(line[0],end.positionMilli);
 }
 assert.deepEqual(c.centerlineMilli.at(-1),c.to.positionMilli);
 }
 }
});
