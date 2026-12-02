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
