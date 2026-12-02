import test from 'node:test';
import assert from 'node:assert/strict';
import {replayClaims} from '../src/replayClaims.ts';
test('claim logs keep operation order and deduplicate within reset segments',()=>{
 const e={id:1,tick:0,message:'claim',playerId:'p2',tactical:{action:'claim',targetId:'room-2'}};
 const frame=(operationIndex,events)=>({operationIndex,tick:0,snapshot:{events}});
 const timeline={frames:[frame(0,[e]),frame(3,[e]),frame(7,[e])],ruleHistory:{changes:[{operationIndex:7,reset:true}]}};
 assert.deepEqual(replayClaims(timeline).map(c=>[c.index,c.operationIndex,c.event.tactical.targetId]),[[0,0,'room-2'],[2,7,'room-2']]);
 assert.deepEqual(replayClaims({frames:[frame(0,[{...e,tactical:undefined}])]}),[]);
});
test('legacy same-tick reset with tail event ID rollback begins a fresh claim segment',()=>{
 const claim={id:1,tick:0,message:'真实争夺',playerId:'p2',tactical:{action:'claim',phase:'started',targetId:'room-2'}};
 const frame=(operationIndex,events)=>({operationIndex,tick:0,snapshot:{events}});
 const frames=[frame(1,[claim]),frame(2,[claim,{id:2}]),frame(3,[]),frame(4,[claim]),frame(5,[claim])];
 assert.deepEqual(replayClaims({frames}).map(c=>c.operationIndex),[1,4]);
 const withoutEmpty=[frames[0],frames[1],frame(3,[claim]),frame(4,[claim])];
 assert.deepEqual(replayClaims({frames:withoutEmpty}).map(c=>c.operationIndex),[1,3]);
});
