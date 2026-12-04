import assert from 'node:assert/strict';
import test from 'node:test';
import {setTimeout as delay} from 'node:timers/promises';

const enabled = process.env.ARENA_INTEGRATION === '1';
const base = process.env.ARENA_BASE_URL ?? 'http://127.0.0.1:8787';

// Two authored QA policies on the existing seal-contest map. No custom scoring.
function project(hold) {
  return {entry:'main.ts',files:{
    'orders.ts':`export const stayOnContestedPoint=${hold};`,
    'main.ts':`import {stayOnContestedPoint as hold} from './orders';
import type {ActionIntentDraft,RuleContext} from '@skyscraper/arena-script-sdk';
export function decide(ctx:RuleContext) {
  const intents:ActionIntentDraft[]=[];
  const point=ctx.world.tactics?.controlPoints[0];
  if(!point)return {intents};
  const carrier=ctx.squad.actors.find(a=>a.role==='gatherer');
  const opponentClaims=ctx.world.actors.some(a=>a.owner!==ctx.player.id&&a.roomId===point.roomId&&a.task?.kind==='claim');
  const disengage=ctx.memory.withdrawn===true||(!hold&&point.contested&&opponentClaims&&carrier?.task?.kind==='claim');
  for(const a of ctx.squad.actors){
    if(a.hp<=0||a.travel)continue;
    const order={actorId:a.id,priority:10};
    const home=ctx.world.rooms.find(r=>r.kind==='base');
    const scoutRoom=ctx.world.rooms.find(r=>r.kind==='resource'&&r.resources>0);
    if(a.role==='scout'&&scoutRoom&&a.roomId!==scoutRoom.id)
      intents.push({...order,type:'move',roomId:scoutRoom.id});
    if(a.role!=='gatherer')continue;
    if(disengage&&home){if(a.roomId!==home.id)intents.push({...order,type:'move',roomId:home.id});}
    else if(a.roomId!==point.roomId)intents.push({...order,type:'move',roomId:point.roomId});
    else if(a.task?.kind!=='claim')intents.push({...order,type:'claim',roomId:point.roomId});
  }
  return {intents,...(disengage?{memoryPatch:{set:{withdrawn:true}}}:{})};
}`
  }};
}
async function http(path,token,body) {
  const result=await fetch(base+'/api/sessions'+path,{method:body===undefined?'GET':'POST',
    headers:{'content-type':'application/json',...(token?{authorization:'Bearer '+token}:{})},
    ...(body!==undefined?{body:JSON.stringify(body)}:{}),signal:AbortSignal.timeout(15000)});
  assert(result.ok,`${result.status} ${path}`);return result.json();
}
async function game(holdSeat){
  const p1=await http('',null,{mode:'online',scenarioId:'seal-contest',seed:42});
  const path='/'+p1.sessionId, teams=[p1,await http(path+'/join',null,{})];
  const projects=teams.map((_,i)=>project(i===holdSeat));
  const publications=await Promise.all(teams.map((c,i)=>http(path+'/scripts/publish',c.token,projects[i])));
  const hashes=publications.map(p=>{assert.deepEqual(p.compilation.diagnostics,[]);return p.compilation.bundle.sourceHash});
  let state;
  const deadline=Date.now()+90000;
  while(Date.now()<deadline){
    state=await http(path+'/state',p1.token);if(state.result)break;
    await delay(500);
  }
  assert(state?.result,'online clock did not reach settlement');
  const [replay,timeline,...archives]=await Promise.all([http(path+'/replay',p1.token),http(path+'/replay/timeline',p1.token),
    ...teams.map((c,i)=>http(path+'/scripts/versions/'+hashes[i],c.token))]);
  const checked=archives.map((a,i)=>{assert.deepEqual(a.project,projects[i]);return a.version.sourceHash});
  assert.deepEqual(checked,hashes);
  assert.notEqual(hashes[0],hashes[1]);
  assert(replay.operations.some(op=>op.type==='scriptAdvance'&&op.runtimeValidated&&teams.every((owner,i)=>
    op.decisions.some(decision=>decision.playerId===owner.playerId&&decision.sourceHash===hashes[i]&&!decision.failure)
  )), 'both rules ran in one authoritative advance');
  assert(!replay.operations.some(op=>op.type==='command'),'no manual commands drove either policy');

  const frames=timeline.frames;
  const final=frames.at(-1).snapshot;
  assert.deepEqual(final.result,replay.finalSnapshot.result);
  assert.deepEqual(final.result,state.result);
  assert.equal(final.result.winner,teams[holdSeat].playerId);
  const settlement=final.events.find(event=>event.kind==='settlement');
  assert.equal(settlement?.tick,final.tick);
  const score=final.players.find(player=>player.id===final.result.winner).score;
  assert(score>=(final.scenarioConfig?.scoreGoal??20));

  const point=final.tactics.controlPoints[0];
  const contested=frames.findIndex(({snapshot})=>snapshot.tactics.controlPoints[0].contested&&teams.every(owner=>
    snapshot.actors.some(actor=>actor.owner===owner.playerId&&actor.roomId===point.roomId&&actor.task?.kind==='claim')
  ));
  assert(contested>=0,'both teams contested the same point');
  const baseRoom=final.rooms.find(room=>room.kind==='base');
  const withdrawal=frames.findIndex(({snapshot},i)=>i>contested&&snapshot.actors.some(actor=>
    actor.owner===teams[1-holdSeat].playerId&&actor.role==='gatherer'&&actor.travel?.targetRoomId===baseRoom.id
  ));
  assert(withdrawal>contested,'yielding carrier withdrew after contest');
  const captured=frames.findIndex(({snapshot},i)=>i>=withdrawal&&
    snapshot.rooms.find(room=>room.id===point.roomId)?.owner===final.result.winner
  );
  assert(captured>=withdrawal,'winner captured the point after withdrawal');
  assert(frames[captured].tick<=settlement.tick);
  return {hashes,winner:final.result.winner,tick:settlement.tick};
}

test('online authority settles two published TypeScript policies after swapping seats',
  {skip:!enabled,timeout:240000},async t=>{
    const first=await game(0),swapped=await game(1);
    assert.deepEqual(first.hashes,[...swapped.hashes].reverse());
    assert.notEqual(first.winner,swapped.winner);
    t.diagnostic(`Replay winners: ${first.winner} at T${first.tick}, ${swapped.winner} at T${swapped.tick}`);
  }
);
