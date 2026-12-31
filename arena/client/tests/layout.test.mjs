import test from "node:test";
import assert from "node:assert/strict";
import {anchor,initial,readDraft,request,scene,themes} from "../src/layout/model.ts";

test("the viewport overlaps a row when moving west and keeps the same recipe",()=>{
  const left=request({...initial,center:{x:-4,y:0}});
  assert.deepEqual(left.bounds,{x:-6,y:-2,width:5,height:5});
  assert.equal(left.bounds.x+left.bounds.width-1,request(initial).bounds.x);
  assert.deepEqual(left.recipe,initial.recipe);
});
test("the same location can be pinned independently on different floors",()=>{
  const here={x:0,y:0,floorHalfSize:2};
  const first=anchor({...initial,floor:1},here,"energy");
  const second=anchor(first,here,"habitat");
  assert.deepEqual(second.recipe.fixed.map(a=>a.kind),["library","habitat"]);
  assert.equal(second.recipe.fixed[1].floorHalfSize,2);
  assert.deepEqual(anchor(second,here).recipe,initial.recipe);
});
test("an omitted floor means F0; only editor recipes are editable",()=>{
  const draft=structuredClone(initial);
  delete draft.recipe.fixed[0].floor;
  assert.equal(anchor(draft,draft.recipe.fixed[0]).recipe.fixed.length,0);
  assert.deepEqual(readDraft(JSON.stringify(draft)),draft);
  delete draft.recipe.kinds;
  assert.throws(()=>readDraft(JSON.stringify(draft)));
  assert.throws(()=>readDraft("{"));
});
test("import accepts optional bridge density only as an integer percentage",()=>{
  const load=extraLinksPct=>readDraft(JSON.stringify({...initial,recipe:{...initial.recipe,extraLinksPct}}));
  for(const pct of [undefined,0,37,100])assert.equal(load(pct).recipe.extraLinksPct,pct);
  for(const pct of [{},[],false,null,"10",-1,0.5,101])assert.throws(()=>load(pct));
});
test("reject malformed rooms, repeated F0 and out-of-range editor fields before replacing a draft",()=>{
  const room=initial.recipe.fixed[0];
  for(const fields of [
    {fixed:null},{fixed:[null]},{fixed:[{...room,x:"0"}]},{fixed:[{...room,floor:null}]},
    {fixed:[room,{...room,floor:undefined}]},{fixed:[{...room,floorHalfSize:4}]},
    {fixed:[{...room,kind:"unknown"}]},{kinds:[["library"]]},{kinds:["library","library"]},
    {startRadius:7},{unknown:true},
  ])assert.throws(()=>readDraft(JSON.stringify({...initial,recipe:{...initial.recipe,...fields}})));
  for(const fields of [{seed:2**32},{floor:6},{center:{x:-99999,y:0}},{radius:4},{fill:-1}])
    assert.throws(()=>readDraft(JSON.stringify({...initial,...fields})));
});
test("all four room uses produce distinct small layouts and native metre coordinates",()=>{
  const rooms=Object.keys(themes).map((kind,x)=>({id:String(x),x,y:0,kind,center:{x:x*8,y:0},floorHalfSize:2}));
  const plan=scene({rooms,floor:1,links:[]},4);
  assert.equal(new Set(plan.rooms.map(r=>r.fittings[0].kind)).size,4);
  assert.equal(plan.rooms[2].x,16);
  assert.equal(plan.rooms[3].fittings[0].lit,true);
  for(const r of plan.rooms){
    const f=r.fittings[0];
    const width=(["Archive","SteamWall"].includes(f.kind)?2.08:1.6)*f.widthScale;
    assert.ok(Math.abs(f.x)-width/2>=.5 && Math.abs(f.x)+width/2<=r.half);
    assert.ok(Math.abs(f.z)-.4>=.5 && Math.abs(f.z)+.4<=r.half);
  }
  assert.deepEqual(scene({rooms,links:[],floor:1},0).rooms.map(r=>r.fittings),[[],[],[],[]]);
});
