import test from 'node:test';
import assert from 'node:assert/strict';
import {readFile} from 'node:fs/promises';
import {compileRule} from '../../../../script-toolchain/src/compile.mjs';
test('real macro/layout sources compile with the stage SDK',async()=>{
 for(const stage of ['macro','layout']){
 const source=await readFile(new URL(`./rules/${stage}.ts`,import.meta.url),'utf8');
 const result=await compileRule({projectKind:'map-rule',files:{'main.ts':source}});
 assert.deepEqual(result.diagnostics,[]);assert.ok(result.bundle);
 }
});
