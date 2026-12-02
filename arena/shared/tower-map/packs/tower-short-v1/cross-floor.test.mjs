import test from 'node:test';import assert from 'node:assert/strict';import {readFile} from 'node:fs/promises';
import {generateLayout} from './generate-layout.mjs';import {crossFloorProposals} from './crossFloorProposals.mjs';
test('five layer pairs have two independent continuous physical stair proposals',async()=>{
 const recipe=JSON.parse(await readFile(new URL('./layout-recipe.json',import.meta.url)));
 const layout=await generateLayout('0000000000000001',recipe),{connections}=crossFloorProposals(layout);
 assert.equal(connections.length,10);
 for(let floor=0;floor<5;floor++){
 const pair=connections.filter(c=>c.from.floorId===`F${floor}`);assert.equal(pair.length,2);assert.notEqual(pair[0].from.socketId,pair[1].from.socketId);
 for(const c of pair){assert.equal(c.to.floorId,`F${floor+1}`);assert.deepEqual(c.centerlineMilli[0],c.from.positionMilli);assert.deepEqual(c.centerlineMilli.at(-1),c.to.positionMilli);
 for(const end of [c.from,c.to]){const room=layout.rooms.find(r=>r.id===end.roomId);assert.ok(room);assert.ok(room.sockets.some(s=>s.id===end.socketId));}
 for(const strip of c.supports){for(const p of [strip.from,strip.to]){for(const n of Object.values(p))assert.ok(Number.isInteger(n));assert.ok(p.x>=1000&&p.x<=95000&&p.y>=1000&&p.y<=95000);}const run=Math.hypot(strip.to.x-strip.from.x,strip.to.y-strip.from.y);assert.ok(run>0);assert.ok(Math.abs(strip.to.z-strip.from.z)/run<=0.25);}
 assert.equal(c.authorityBake,'not-run');}
 }
});
