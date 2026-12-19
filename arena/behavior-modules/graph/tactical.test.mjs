import assert from 'node:assert/strict';
import test from 'node:test';
import {readFileSync} from 'node:fs';
import {spawnSync} from 'node:child_process';
import {build} from '../../script-toolchain/node_modules/esbuild/lib/main.js';
import {compileRule} from '../../script-toolchain/src/compile.mjs';
const built=await build({entryPoints:[new URL('./index.ts',import.meta.url).pathname],bundle:true,write:false,format:'esm',platform:'node'});
const api=await import('data:text/javascript;base64,'+Buffer.from(built.outputFiles[0].text).toString('base64'));
const runner=process.env.ARENA_SCRIPT_RUNNER;
const actor={id:'guard',owner:'p',role:'guard',roomId:'room-3',hp:100,maxHp:100,cargo:0,cargoCapacity:24};
const enemy=(id,hp=80)=>({id,roomId:'room-3',hp,maxHp:80,worldPosition:{x:0,y:0},state:'guarding'});
const building=(id,owner='p',hp=50,maxHp=100)=>({id,owner,roomId:'room-3',hp,maxHp,constructionTicks:5,requiredTicks:5,worldPosition:{x:0,y:0}});
function ctx(){return {tick:10,player:{id:'p',materials:3},squad:{actors:[structuredClone(actor)]},world:{rooms:[{id:'room-0',kind:'base',q:0,r:0,owner:'p',enemyHp:0},{id:'room-3',kind:'ruins',q:1,r:0,owner:null,enemyHp:160},{id:'room-2',kind:'control',q:0,r:1,owner:null,enemyHp:0}],actors:[],buildings:[building('facility')],enemies:[enemy('enemy-a'),enemy('enemy-b')],tactics:{actorStates:[{actorId:'guard',weapon:'staff',energy:3,maxEnergy:3,castReadyTick:0}],controlPoints:[{roomId:'room-2',progressTicks:2,requiredTicks:6,contested:false}]}},tasks:{items:[]},memory:{},limits:{maxIntents:8,maxTaskPatches:8,maxMemoryBytes:32768}};}
function graph(module){return {schemaVersion:2,graphId:'tactics',revision:0,roles:[{id:'role',role:'guard',initialStateId:'state',fallbackStateId:'state'}],states:[{id:'state',name:'tactics',treeId:'request',entry:[],exit:[]}],transitions:[],nodes:[{id:'request',type:'module',moduleId:module.moduleId,fallback:'hold'},{id:'hold',type:'hold',reason:'fallback'}],modules:[module]};}
async function compile(g){const project=api.toGraphSourceProject(g),compiled=await compileRule(project);assert.deepEqual(compiled.diagnostics,[]);return {project,...compiled};}
async function execute(g,context){const {bundle}=await compile(g);const result=spawnSync(runner,[],{input:JSON.stringify({bundle,context})+'\n',encoding:'utf8'});assert.equal(result.status,0,result.stderr);const output=JSON.parse(result.stdout);assert.equal(output.failure,undefined,JSON.stringify(output));return output;}
const visit=output=>output.decision.memoryPatch.set.aiTrace.actors[0].moduleVisits[0];
test('four typed tactical instances compile; old graph project fixtures retain every byte',async()=>{
 for(const kind of api.TACTICAL_MODULE_KINDS)await compile(graph(api.createTacticalModule(kind,kind)));
 for(const file of ['v040-logistics-project.json','v050-shortcut-project.json','v060-composition-project.json']){
  const fixture=JSON.parse(readFileSync(new URL('./fixtures/'+file,import.meta.url),'utf8'));
  const project=fixture.project??fixture;const recovered=api.recoverRuleGraph(project);assert.ok(recovered,file);assert.deepEqual(api.toGraphSourceProject(recovered),project,file);
 }
});
test('actual V8 preserves selected enemy IDs and original request facts', {skip:!runner},async()=>{
 const g=graph(api.createTacticalModule('attack','focus')),context=ctx();context.world.enemies=[enemy('b',4),enemy('a',4),enemy('lower',2),enemy('dead',0)];
 let out=await execute(g,context);assert.equal(out.decision.intents[0].targetId,'lower');assert.deepEqual(visit(out).observed,{hp:2,maxHp:80});assert.equal(visit(out).reasonCode,'attack-requested');
 g.modules[0].config.target={type:'enemy',enemyId:'b'};out=await execute(g,context);assert.equal(out.decision.intents[0].targetId,'b');
 g.modules[0].config.target={type:'enemy',enemyId:'gone'};out=await execute(g,context);assert.deepEqual(out.decision.intents,[]);assert.equal(visit(out).reasonCode,'target-missing');assert.equal(visit(out).resolvedId,undefined);assert.equal(visit(out).fallbackNodeId,'hold');
});
test('actual V8 repairs own completed damaged buildings by missing HP then stable ID', {skip:!runner},async()=>{
 const g=graph(api.createTacticalModule('repair','fix')),context=ctx();context.world.buildings=[building('other','enemy',1),building('full','p',100),{...building('unfinished','p',1),constructionTicks:1},building('b','p',20),building('a','p',20),building('percent','p',1,2)];
 const out=await execute(g,context);assert.equal(out.decision.intents[0].buildingId,'a');assert.deepEqual(visit(out).observed,{hp:20,maxHp:100,materials:3});assert.equal(visit(out).reasonCode,'repair-requested');
});
test('guard repair is an opt-in, collision-safe fragment with the original tree as fallback',async()=>{
 const original=graph(api.createTacticalModule('claim','guard-repair'));
 const {patch,rootId,moduleId}=api.addGuardRepairFragment(original,original.states[0],api.guardRepairModule('room-2'));
 assert.equal(original.states[0].treeId,'request');
 assert.equal(original.modules.length,1);
 const inserted=api.applyGraphPatch(original,patch);
 assert.equal(inserted.revision,1);
 assert.equal(inserted.states[0].treeId,rootId);
 assert.notEqual(moduleId,'guard-repair');
 const condition=inserted.nodes.find(node=>node.id===rootId);
 const repair=inserted.nodes.find(node=>node.id===condition.yes);
 assert.equal(condition.no,'request');
 assert.equal(repair.fallback,'request');
 assert.equal(repair.moduleId,moduleId);
 assert.deepEqual(inserted.modules[1].roleFilter,['guard']);
 assert.deepEqual(api.diagnoseGraph(inserted),[]);
 const {project}=await compile(inserted);
 assert.deepEqual(api.recoverRuleGraph(project),inserted);
});
test('actual V8 repairs only in the cleared room with spare materials, otherwise resumes the old rule',{skip:!runner},async()=>{
 const original=graph(api.createTacticalModule('claim','prior'));
 const {patch}=api.addGuardRepairFragment(original,original.states[0],api.guardRepairModule('room-2'));
 const added=api.applyGraphPatch(original,patch);
 const context=ctx();
 context.player.materials=2;
 context.squad.actors[0].roomId='room-2';
 context.world.buildings[0].roomId='room-2';
 const prior=(await execute(original,context)).decision.intents;
 assert.equal(prior[0].type,'claim');
 assert.deepEqual((await execute(added,context)).decision.intents,[{type:'repair',actorId:'guard',buildingId:'facility',priority:20}]);
 for(const change of [
  c=>{c.player.materials=1;}, c=>{c.player.materials=0;},
  c=>{c.world.rooms[2].enemyHp=8;}, c=>{delete c.world.rooms[2].enemyHp;},
  c=>{c.world.buildings[0].hp=100;}, c=>{c.world.buildings[0].owner='other';},
 ]){
  const blocked=structuredClone(context);change(blocked);
  assert.deepEqual((await execute(added,blocked)).decision.intents,prior);
 }
 context.squad.actors[0].roomId='room-0';
 assert.equal(visit(await execute(added,context)).moduleId,'prior');
});
test('guard repair keeps the first-expedition retreat ahead of repairs, including later threshold edits',{skip:!runner},async()=>{
 const defaults=await build({entryPoints:[new URL('../defaults.ts',import.meta.url).pathname],bundle:true,write:false,format:'esm',platform:'node'});
 const {createFirstExpeditionPlan}=await import('data:text/javascript;base64,'+Buffer.from(defaults.outputFiles[0].text).toString('base64'));
 const original=api.fromBehaviorPlan(createFirstExpeditionPlan());
 const guard=original.roles.find(r=>r.role==='guard');
 const state=original.states.find(s=>s.id===guard.initialStateId);
 const {patch}=api.addGuardRepairFragment(original,state,api.guardRepairModule());
 const added=api.applyGraphPatch(original,patch);
 assert.deepEqual(added.nodes.slice(0,original.nodes.length),original.nodes);
 assert.deepEqual(added.states.filter(s=>s.id!==state.id),original.states.filter(s=>s.id!==state.id));
 assert.equal(added.modules.filter(m=>m.kind==='retreat').length,1);
 const context=ctx();
 context.world.enemies=[];
 context.world.rooms[1].enemyHp=0;
 context.squad.actors[0].hp=5;
 const retreat=(await execute(original,context)).decision.intents;
 assert.deepEqual(retreat,[{type:'move',actorId:'guard',roomId:'room-0',priority:100}]);
 assert.deepEqual((await execute(added,context)).decision.intents,retreat);
 context.squad.actors[0].hp=21;
 assert.equal((await execute(added,context)).decision.intents[0].type,'repair');
 added.modules.find(m=>m.kind==='retreat').config.hpThreshold=21;
 assert.deepEqual((await execute(added,context)).decision.intents,retreat);
 assert.deepEqual(api.diagnoseGraph(added),[]);
 const next=api.addGuardRepairFragment(added,added.states.find(s=>s.id===state.id),api.guardRepairModule('room-0'));
 const twice=api.applyGraphPatch(added,next.patch);
 assert.deepEqual(api.diagnoseGraph(twice),[]);
 assert.deepEqual((await execute(twice,context)).decision.intents,retreat);
});
test('actual V8 follows room travel and holds active authority tasks without fabricating effects', {skip:!runner},async()=>{
 const g=graph(api.createTacticalModule('claim','point')),context=ctx();
 let out=await execute(g,context);assert.equal(out.decision.intents[0].type,'move');assert.equal(visit(out).reasonCode,'moving');
 context.squad.actors[0].roomId='room-2';out=await execute(g,context);assert.deepEqual(out.decision.intents,[{type:'claim',actorId:'guard',priority:20,roomId:'room-2'}]);
 context.squad.actors[0].task={kind:'claim',target:'room-2',stage:'claiming',blockedReason:null};out=await execute(g,context);assert.deepEqual(out.decision.intents,[]);assert.equal(visit(out).reasonCode,'claim-active');
 context.world.tactics=undefined;out=await execute(g,context);assert.equal(visit(out).reasonCode,'tactics-unavailable');assert.equal(visit(out).resolvedId,undefined);
});
test('same generated cast flows through actual native skill evidence; busy actor holds', {skip:!runner},async()=>{
 const g=graph(api.createTacticalModule('cast','ink')),context=ctx();
 let out=await execute(g,context);assert.equal(out.decision.intents[0].type,'cast');assert.equal(visit(out).reasonCode,'cast-requested');assert.equal(out.chants[0].intentIndex,0);assert.equal(out.chants[0].targetId,'enemy-a');assert.equal(out.chants[0].reasonCode,undefined);
 for(const [field,reason] of [['cast','cast-active'],['recovery','recovery-active']]){
  const busy=ctx();busy.world.enemies=[];busy.world.tactics.actorStates[0][field]={endsTick:14};out=await execute(g,busy);assert.deepEqual(out.decision.intents,[]);assert.equal(visit(out).reasonCode,reason);assert.equal(out.chants,undefined);
 }
});
test('fragments bind selector rooms; explicit skill handover archives its actual file',async()=>{
 const g=graph(api.createTacticalModule('cast','ink')),fragment=api.exportGraphFragment(g,'request');
 assert.deepEqual(api.graphFragmentRefs(fragment),[{type:'room',roomId:'room-3'}]);
 const inserted=api.importGraphFragment(g,fragment,{rooms:{'room-3':'room-2'},ownRoles:{}});assert.equal(inserted.patch.operations.find(op=>op.type==='putModule').module.config.target.roomId,'room-2');
 const {project,activeFile}=api.createInkStrikeSourceProject(g);assert.equal(activeFile,'skills/ink-strike.ts');const compiled=await compileRule(project);assert.deepEqual(compiled.diagnostics,[]);
 if(runner){
  const run=bundle=>JSON.parse(spawnSync(runner,[],{input:JSON.stringify({bundle,context:ctx()})+'\n',encoding:'utf8'}).stdout);
  const original=run(compiled.bundle);assert.equal(original.chants[0].skillSourceHash,compiled.bundle.sourceHash);assert.equal(original.chants[0].reasonCode,undefined);
  const edited=structuredClone(project);edited.files[activeFile]=edited.files[activeFile].replace('api.seal(api.channel(api.observe()));','api.channel(api.observe());');
  const next=await compileRule(edited);assert.deepEqual(next.diagnostics,[]);assert.notEqual(next.bundle.sourceHash,compiled.bundle.sourceHash);assert.equal(run(next.bundle).chants[0].reasonCode,'chant-mismatch');
 }
 assert.equal(api.recoverRuleGraph(project),null);assert.equal(api.readArchivedRuleGraph(project).graphId,g.graphId);assert.deepEqual(api.getInkStrikeSourceRef(project),{file:activeFile,line:3,column:1});
 const arbitrary=structuredClone(project);arbitrary.files['main.ts']="export {decide} from './graph-runtime';\n";assert.equal(api.getInkStrikeSourceRef(arbitrary),null);
});
test('mixed tactical and custom leaves keep one native decision and actual visit order', {skip:!runner},async()=>{
 const focus=api.createTacticalModule('attack','focus');focus.config.target={type:'enemy',enemyId:'gone'};
 let g=graph(focus);
 const definition=await api.saveCustomModuleDefinition({...api.createCustomModuleDraft('return-body'),fields:[],exits:[],source:`import type {Input,Result} from './types';\nexport function decide(input:Input):Result{return {type:'action',intent:{type:'deliver'},reason:'return cargo'};}\n`});
 g=api.applyGraphPatch(g,api.addCustomModule(g,definition,'return'));
 g.nodes[0].fallback='return-node';g.nodes.push({id:'return-node',type:'module',moduleId:'return',fallback:'hold'});
 const out=await execute(g,ctx());assert.deepEqual(out.decision.intents,[{type:'deliver',actorId:'guard',priority:20}]);
 const visits=out.decision.memoryPatch.set.aiTrace.actors[0].moduleVisits;
 assert.deepEqual(visits.map(v=>[v.moduleId,v.reasonCode]),[['focus','target-missing'],['return','custom-selected']]);
 assert.equal(visits[0].fallbackNodeId,'return-node');
});
