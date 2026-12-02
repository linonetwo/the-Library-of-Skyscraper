import test from 'node:test';import assert from 'node:assert/strict';import {readFile} from 'node:fs/promises';import {PNG} from 'pngjs';import {build} from './pack.mjs';
test('deterministic atlas reconstructs every source pixel',async()=>{
 const a=await build(),b=await build();assert.deepEqual(a.png,b.png);assert.deepEqual(a.metadata,b.metadata);const atlas=PNG.sync.read(a.png);
 for(const frame of Object.values(a.metadata.frames)){const src=PNG.sync.read(await readFile(new URL(`../../../client/public/assets/${frame.source}`,import.meta.url)));const rebuilt=new PNG({width:frame.sourceSize.w,height:frame.sourceSize.h});PNG.bitblt(atlas,rebuilt,frame.frame.x,frame.frame.y,frame.frame.w,frame.frame.h,frame.trim.x,frame.trim.y);assert.deepEqual(rebuilt.data,src.data,frame.source);const f=frame.frame;for(let dy=-2;dy<=f.h+1;dy++)for(let dx=-2;dx<=f.w+1;dx++){if(Math.abs(dx+0.5-(f.w/2))<=(f.w/2)+1.5 && Math.abs(dy+0.5-(f.h/2))<=(f.h/2)+1.5 && (dx===-2||dx===f.w+1||dy===-2||dy===f.h+1)){assert.equal(atlas.data[((f.y+dy)*atlas.width+f.x+dx)*4+3],0,frame.source+' gutter');}else if((dx===-1||dx===f.w||dy===-1||dy===f.h)&&dx>=-1&&dx<=f.w&&dy>=-1&&dy<=f.h){const x=Math.max(0,Math.min(f.w-1,dx)),y=Math.max(0,Math.min(f.h-1,dy));const at=((f.y+dy)*atlas.width+f.x+dx)*4,near=((f.y+y)*atlas.width+f.x+x)*4;assert.deepEqual(atlas.data.subarray(at,at+4),atlas.data.subarray(near,near+4),frame.source+' extrusion');}}}
});

test('discovers delivered directions in stable order and rejects incomplete layers',async()=>{
 const {mkdtemp,mkdir,copyFile,rm}=await import('node:fs/promises');const {tmpdir}=await import('node:os');const path=await import('node:path');const {pathToFileURL}=await import('node:url');
 const dir=await mkdtemp(path.join(tmpdir(),'r2-atlas-'));try{
  for(const d of ['sw','se','e']){await mkdir(path.join(dir,`doll-${d}-r2`));for(const layer of ['base','hair-bob','hair-bun','mantle'])await copyFile(new URL(`../../../client/public/assets/doll-e-r2/${layer}.png`,import.meta.url),path.join(dir,`doll-${d}-r2`,`${layer}.png`));}
  const root=pathToFileURL(dir+'/');const a=await build(root),b=await build(root);assert.deepEqual(a.png,b.png);assert.deepEqual(Object.keys(a.metadata.frames),['E','SE','SW'].flatMap(d=>['base','hair-bob','hair-bun','mantle'].map(l=>`${d}/${l}`)));
  await rm(path.join(dir,'doll-se-r2','mantle.png'));await assert.rejects(build(root),/ENOENT/);
 }finally{await rm(dir,{recursive:true,force:true})}
});

test('outfit layers are registered only as a complete per-direction set',async()=>{
 const {mkdtemp,mkdir,copyFile,rm}=await import('node:fs/promises');const {tmpdir}=await import('node:os');const path=await import('node:path');const {pathToFileURL}=await import('node:url');
 const dir=await mkdtemp(path.join(tmpdir(),'r2-outfit-'));try{
  for(const d of ['e','sw']){await mkdir(path.join(dir,`doll-${d}-r2`));for(const l of ['base','hair-bob','hair-bun','mantle'])await copyFile(new URL(`../../../client/public/assets/doll-${d}-r2/${l}.png`,import.meta.url),path.join(dir,`doll-${d}-r2`,`${l}.png`));}
  const root=pathToFileURL(dir+'/');const old=await build(root);assert.equal(old.metadata.frames['SW/body'],undefined);
  for(const l of ['body','coat-ink','coat-field'])await copyFile(new URL('../../../client/public/assets/doll-sw-r2/base.png',import.meta.url),path.join(dir,'doll-sw-r2',`${l}.png`));
  const a=await build(root),b=await build(root);assert.deepEqual(a.png,b.png);for(const l of ['body','coat-ink','coat-field']){const f=a.metadata.frames[`SW/${l}`];assert.ok(f);const atlas=PNG.sync.read(a.png),src=PNG.sync.read(await readFile(path.join(dir,'doll-sw-r2',`${l}.png`))),restored=new PNG({width:f.sourceSize.w,height:f.sourceSize.h});PNG.bitblt(atlas,restored,f.frame.x,f.frame.y,f.frame.w,f.frame.h,f.trim.x,f.trim.y);assert.deepEqual(restored.data,src.data);}
  assert.equal(a.metadata.frames['E/body'],undefined);await rm(path.join(dir,'doll-sw-r2','coat-field.png'));await assert.rejects(build(root),/Incomplete outfit layers for SW/);
 }finally{await rm(dir,{recursive:true,force:true})}
});
