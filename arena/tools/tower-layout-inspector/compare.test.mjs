import test from 'node:test';
import assert from 'node:assert/strict';
import {compare,render} from './compare.mjs';
const edge=(a,b,path)=>({floorId:'F0',socketRefs:[a,b],path});
const proposal=connections=>({status:'authoring-layout-proposal-not-baked',rooms:[],connections});
test('normalizes widths but retains both actual paths and detects added edges',()=>{
 const a=proposal([edge('F0/room-1/w12/east','F0/room-2/w14/west',[[1,2],[3,2]])]);
 const b=proposal([edge('F0/room-2/w12/west','F0/room-1/w14/east',[[1,3],[3,3]]),edge('F0/room-3/w12/east','F0/room-4/w12/west',[[4,4],[5,4]])]);
 const rows=compare(a,b,'F0');assert.equal(rows.length,2);assert.ok(rows.some(r=>r.a&&r.b&&r.a.path[0][1]!==r.b.path[0][1]));assert.equal(rows.filter(r=>!r.a&&r.b).length,1);
 assert.match(render(a,b),/白虚线/);assert.throws(()=>render({},b));
});
