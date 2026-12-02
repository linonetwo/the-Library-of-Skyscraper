import test from 'node:test';import assert from 'node:assert/strict';import {readFile} from 'node:fs/promises';import {PNG} from 'pngjs';import {build} from './pack.mjs';
test('deterministic atlas reconstructs every source pixel',async()=>{
 const a=await build(),b=await build();assert.deepEqual(a.png,b.png);assert.deepEqual(a.metadata,b.metadata);const atlas=PNG.sync.read(a.png);
 for(const frame of Object.values(a.metadata.frames)){const src=PNG.sync.read(await readFile(new URL(`../../../client/public/assets/${frame.source}`,import.meta.url)));const rebuilt=new PNG({width:frame.sourceSize.w,height:frame.sourceSize.h});PNG.bitblt(atlas,rebuilt,frame.frame.x,frame.frame.y,frame.frame.w,frame.frame.h,frame.trim.x,frame.trim.y);assert.deepEqual(rebuilt.data,src.data,frame.source);}
});
