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

test('BFS returns actual edges and shortest room chain', async()=>{
 const {route}=await import('./compare.mjs');
 const e=(a,b)=>edge(`F0/room-${a}/w12/east`,`F0/room-${b}/w14/west`,[[a,0],[b,0]]);
 const p=proposal([e(0,1),e(1,2),e(0,2),e(2,3)]);
 const result=route(p,'F0','F0/room-0','F0/room-3');
 assert.deepEqual(result.rooms,['F0/room-0','F0/room-2','F0/room-3']);
 assert.equal(result.links.length,2);assert.equal(route(p,'F1','F1/room-0','F1/room-3'),null);
});

test('generated browser script parses and initializes floor controls', async()=>{
 const vm=await import('node:vm');
 const p=proposal([]);p.rooms=[{id:'F0/room-0/w12',floorId:'F0',bounds:[0,0,1,1]}];
 const html=render(p,p);const script=html.match(/<script>([\s\S]*)<\/script>/)[1];
 const elements=new Map();function element(id){if(!elements.has(id))elements.set(id,{children:[],append(x){this.children.push(x)},setAttribute(){},innerHTML:'',value:'',textContent:''});return elements.get(id)}
 const document={getElementById:element,querySelectorAll:()=>element('floors').children,createElement:()=>({setAttribute(){}})};
 new vm.Script(script).runInNewContext({document});assert.equal(element('floors').children.length,6);
});
