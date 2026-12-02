import test from 'node:test';import assert from 'node:assert/strict';
import {compare} from './topology-witness.mjs';
test('semantic endpoint topology and same named anchor route differ between fixed seeds',async()=>{
 const result=await compare();assert.ok(result.onlySeed1.length);assert.ok(result.onlySeed2.length);assert.deepEqual(result.seed1.anchors,result.seed2.anchors);assert.notDeepEqual(result.seed1.route,result.seed2.route);
});
