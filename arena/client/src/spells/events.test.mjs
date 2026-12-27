import { test } from 'node:test';
import assert from 'node:assert/strict';
import { inkCue } from './events.ts';

const p = {x:1,y:2}, tip = {x:12,y:34};
const cast = {action:'cast',actorId:'a',targetId:'b',phase:'released',
  targetPosition:p,values:{hpBefore:4,hpAfter:0}};
const project = (x,y)=>({x:2*x,y:3*y});

test('actual delta; missing historical tip does not invent a ray',()=>{
  assert.deepEqual(inkCue(cast,project),{kind:'strike',impact:{x:2,y:6},damage:4,tip:undefined});
});
test('start and interruption stay at source even with target fields',()=>{
  for(const [phase,kind] of [['started','charge'],['interrupted','break']]){
    assert.deepEqual(inkCue({...cast,phase},project,tip),{kind,tip});
    assert.equal(inkCue({...cast,phase},project),undefined);
  }
});
test('no speculative seal',()=>{
  for(const update of [{phase:'rejected'},{action:'attack'},{targetPosition:undefined},
    {values:{hpBefore:4,hpAfter:4}}]){
    assert.equal(inkCue({...cast,...update},project,tip),undefined);
  }
});
