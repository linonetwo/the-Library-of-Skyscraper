import test from 'node:test';import assert from 'node:assert/strict';import {readFile} from 'node:fs/promises';import {atlasGeometry,r2FrameIds} from '../src/r2Atlas.ts';
test('real atlas keeps full canvas, trim, public pivot and bun IDs',async()=>{
 const atlas=JSON.parse(await readFile(new URL('../public/assets/doll-r2-atlas/atlas.json',import.meta.url)));
 for(const direction of ['SW','E'])for(const hair of ['bob','bun','none'])for(const mantle of [false,true])for(const id of r2FrameIds(direction,hair,mantle)){const frame=atlasGeometry(atlas.frames[id]);assert.deepEqual(frame.sourceSize,{w:360,h:480});assert.deepEqual(frame.pivot,{x:152,y:408});assert.ok(frame.frame.x>=0&&frame.frame.y>=0);assert.ok(frame.frame.x+frame.frame.w<=atlas.size.w&&frame.frame.y+frame.frame.h<=atlas.size.h);}
 assert.deepEqual(r2FrameIds('E','bun',true),['E/base','E/mantle','E/hair-bun']);
});
