import test from 'node:test';
import assert from 'node:assert/strict';
import {fileURLToPath} from 'node:url';

test('stdio dresses the same actor and reads the drawn slots',{skip:process.env.ARENA_BROWSER!=='1',timeout:90000},async t=>{
 const {Client}=await import('../tools/node_modules/@modelcontextprotocol/sdk/dist/esm/client/index.js');
 const {StdioClientTransport}=await import('../tools/node_modules/@modelcontextprotocol/sdk/dist/esm/client/stdio.js');
 const client=new Client({name:'atelier',version:'1'});
 await client.connect(new StdioClientTransport({command:process.execPath,args:[fileURLToPath(new URL('../tools/server.mjs',import.meta.url))],env:process.env,stderr:'pipe'}));
 t.after(()=>client.close());
 const call=async(name,args={})=>{
  const r=await client.callTool({name,arguments:args});assert(!r.isError,r.content[0].text);return r.content[0];
 };
 const action=action=>call('Input.action',{action});
 const state=async()=>JSON.parse((await call('Page.getState')).text).workshop;
 await call('Page.open');await action({type:'openFitting',direction:'SW'});
 const initial=await state();assert.equal(initial.study,'fitting');assert(initial.ready);
 await action({type:'dressFitting',hair:'bun',mantle:false});
 const dressed=await state();assert.equal(dressed.hair,'bun');assert.equal(dressed.mantle,false);
 assert(dressed.coatAvailable);
 await action({type:'dressFitting',coat:'field'});const field=await state();
 assert.deepEqual([field.coat,field.hair,field.mantle],['field','bun',false]);
 await action({type:'dressFitting',direction:'SE',mantle:true});
 const turned=await state();assert.equal(turned.direction,'SE');assert.equal(turned.hair,'bun');
 assert.equal((await call('Page.captureScreenshot')).mimeType,'image/png');
 await action({type:'returnToArena'});assert.equal(await state(),null);
 if(process.env.ARENA_INTEGRATION==='1'){
  await action({type:'startTraining'});await action({type:'openCharacterFitting'});
  await action({type:'dressFitting',coat:'field',hair:'bob',mantle:false});
  assert.equal((await state()).coat,'field');
  await action({type:'closeCharacterFitting'});assert.equal(await state(),null);
 }
 await call('Page.close');
});
