import {test} from 'node:test';
import assert from 'node:assert/strict';
import fs from 'node:fs';
import os from 'node:os';
import {createHash} from 'node:crypto';
import path from 'node:path';
import pngjs from 'pngjs';
import {build} from './register.mjs';
const {PNG}=pngjs;
function fixture(t) {
  const root=fs.mkdtempSync(path.join(os.tmpdir(),'r4-register-'));
  t.after(()=>fs.rmSync(root,{recursive:true,force:true}));
  for(const [name,color] of [['body',[255,0,0,255]],['head',[0,0,255,128]]]) {
    const png=new PNG({width:2,height:2});
    for(let i=0;i<png.data.length;i+=4) png.data.set(color,i);
    fs.writeFileSync(path.join(root,`${name}.png`),PNG.sync.write(png));
  }
  const m={schema:'arena-r4-registration-v1',canvas:[8,12],anchors:{crown:[4,1],chin:[4,3],groundAnchor:[4,9],shoulders:[[3,4],[5,4]],hips:[[3,6],[5,6]]},layers:[{id:'body',source:'body.png',crop:[0,0,2,2],dest:[2,2,2,2]},{id:'head',source:'head.png',crop:[0,0,2,2],dest:[2,2,2,2]}]};
  const input=path.join(root,'input.json'); fs.writeFileSync(input,JSON.stringify(m));
  return {root,m,input,out:path.join(root,'out')};
}
test('shared canvas, source-over order, metadata and deterministic rebuild',t=>{
  const f=fixture(t), first=build(f.input,f.out);
  const image=PNG.sync.read(fs.readFileSync(path.join(f.out,'preview.png')));
  assert.deepEqual([image.width,image.height],[8,12]);
  assert.deepEqual([...image.data.subarray((2*8+2)*4,(2*8+2)*4+4)],[127,0,128,255]);
  assert.equal(first.layers[0].sourceSize[0],2);
  assert.equal(first.layers[0].sourceSha256.length,64);
  const before=fs.readFileSync(path.join(f.out,'registration.json'));
  build(f.input,f.out); assert.deepEqual(fs.readFileSync(path.join(f.out,'registration.json')),before);
});
test('reject invalid geometry and output containing source',t=>{
  const f=fixture(t); assert.throws(()=>build(f.input,f.root),/contains an input/);
  f.m.layers[0].crop=[0,0,3,2];fs.writeFileSync(f.input,JSON.stringify(f.m));
  assert.throws(()=>build(f.input,f.out),/crop outside source/);
  f.m.anchors.chin=[4,7];fs.writeFileSync(f.input,JSON.stringify(f.m));
  assert.throws(()=>build(f.input,f.out),/four head/);
});
test('refuses a source whose fixed lineage hash does not match',t=>{
  const f=fixture(t);
  f.m.layers[0].expectedSourceSha256='0'.repeat(64);
  fs.writeFileSync(f.input,JSON.stringify(f.m));
  assert.throws(()=>build(f.input,f.out),/source SHA-256 mismatch/);
});
test('layer named preview cannot overwrite composite and all recorded hashes match',t=>{
  const f=fixture(t);
  f.m.layers[0].id='preview';
  fs.writeFileSync(f.input,JSON.stringify(f.m));
  const result=build(f.input,f.out);
  const digest=file=>createHash('sha256').update(fs.readFileSync(path.join(f.out,file))).digest('hex');
  assert.equal(result.layers[0].output,'layers/preview.png');
  assert.equal(result.preview.path,'preview.png');
  for(const layer of result.layers) assert.equal(digest(layer.output),layer.outputSha256);
  assert.equal(digest(result.preview.path),result.preview.sha256);
  const composite=PNG.sync.read(fs.readFileSync(path.join(f.out,result.preview.path)));
  const layer=PNG.sync.read(fs.readFileSync(path.join(f.out,result.layers[0].output)));
  assert.notDeepEqual(composite.data,layer.data);
});
