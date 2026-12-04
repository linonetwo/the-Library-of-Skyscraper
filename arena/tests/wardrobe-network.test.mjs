import test from 'node:test';
import assert from 'node:assert/strict';
import {spawn} from 'node:child_process';
import {createServer} from 'node:net';
import {mkdtemp,rm} from 'node:fs/promises';
import {fileURLToPath} from 'node:url';
import {tmpdir} from 'node:os';
import {join,resolve} from 'node:path';

// Dedicated local authority: never touches a developer's running match.
test('HTTP/WS independent owners observe wardrobe, reconnect and exported replay', {timeout:60000,skip:!process.env.ARENA_TEST_BINARY}, async t=>{
 const scratch=await mkdtemp(join(tmpdir(),'wardrobe-network-'));
 const reservation=createServer();await new Promise(resolve=>reservation.listen(0,'127.0.0.1',resolve));const port=reservation.address().port;await new Promise(resolve=>reservation.close(resolve));
 const binary=resolve(process.env.ARENA_TEST_BINARY);
 const server=spawn(binary,[],{cwd:fileURLToPath(new URL('../server/',import.meta.url)),env:{...process.env,ARENA_BIND_ADDR:'127.0.0.1',ARENA_PORT:String(port),ARENA_DATA_DIR:scratch},stdio:['ignore','pipe','pipe']});
 let startError;let stopped=false;const closed=new Promise(done=>{server.once('error',e=>{startError=e;stopped=true;done();});server.once('close',()=>{stopped=true;done();});});
 let logs='';server.stdout.on('data',x=>logs+=x);server.stderr.on('data',x=>logs+=x);
 t.after(async()=>{if(!stopped){server.kill('SIGTERM');const force=setTimeout(()=>server.kill('SIGKILL'),1000);await closed;clearTimeout(force);}await rm(scratch,{recursive:true,force:true});});
 const base=`http://127.0.0.1:${port}`;
 async function http(path,body,token,status=200){const response=await fetch(base+path,{method:body===undefined?'GET':'POST',headers:{'Content-Type':'application/json',...(token?{Authorization:`Bearer ${token}`}:{})},body:body===undefined?undefined:JSON.stringify(body)});assert.equal(response.status,status,path);return response.json();}
 for(let n=0;;n++){if(startError)throw startError;if(stopped)throw new Error('Authority exited: '+logs);try{const health=await fetch(base+'/health');if(!health.ok)throw new Error('Not ready');break;}catch{if(n>100)throw new Error(logs);await new Promise(resolve=>setTimeout(resolve,50));}}
 const a=await http('/api/sessions',{mode:'online',seed:42});const b=await http(`/api/sessions/${a.sessionId}/join`,{});
 assert.notEqual(a.token,b.token);assert.notEqual(a.playerId,b.playerId);assert.equal(a.sessionId,b.sessionId);
 const open=credential=>{const socket=new WebSocket(`ws://127.0.0.1:${port}/ws/${credential.sessionId}?token=${credential.token}`);const snapshots=[];socket.addEventListener('message',e=>snapshots.push(JSON.parse(e.data)));return {socket,snapshots};};
 const wait=async(client,predicate)=>{for(let n=0;n<100;n++){const found=client.snapshots.findLast(predicate);if(found)return found;await new Promise(resolve=>setTimeout(resolve,50));}throw new Error('WS state missing '+JSON.stringify(client.snapshots.at(-1)));};
 const one=open(a),two=open(b);t.after(()=>{one.socket.close();two.socket.close();});
 const appearance={outfit:'scholar',hair:'ivory',weapon:false,top:'field',mantle:true};
 const command=(credential,body,status=200)=>http(`/api/sessions/${a.sessionId}/commands`,body,credential.token,status);
 await command(b,{type:'equip',actorId:'p1-scout',appearance},400);
 await command(a,{type:'equip',actorId:'p1-scout',appearance});
 const matches=mantle=>s=>s.actors.some(x=>x.id==='p1-scout'&&x.appearance.top==='field'&&x.appearance.mantle===mantle);
 const worn=await wait(two,matches(true));assert.ok(worn.actors.some(x=>x.owner==='p2'));await wait(one,matches(true));
 await command(a,{type:'equip',actorId:'p1-scout',appearance:{...appearance,mantle:false}});
 await wait(two,matches(false));await wait(one,matches(false));
 two.socket.close();const reconnected=open(b);t.after(()=>reconnected.socket.close());const restored=await wait(reconnected,matches(false));assert.equal(restored.players.length,2);
 // Same guest credential remains valid; its own actor can still be equipped.
 await command(b,{type:'equip',actorId:'p2-scout',appearance:{...appearance,top:'ink',mantle:true}});
 await wait(reconnected,s=>matches(false)(s)&&s.actors.some(x=>x.id==='p2-scout'&&x.appearance.top==='ink'));
 const replay=await http(`/api/sessions/${a.sessionId}/replay`,undefined,a.token);
 const timeline=await http(`/api/sessions/${a.sessionId}/replay/timeline`,undefined,a.token);
 assert.ok(matches(false)(replay.finalSnapshot));assert.ok(matches(false)(timeline.frames.at(-1).snapshot));
 const equips=replay.operations.filter(o=>o.type==='command'&&o.command.type==='equip');assert.equal(equips.length,3);assert.equal(equips[1].command.appearance.mantle,false);
 assert.ok(!JSON.stringify(replay).includes(a.token)&&!JSON.stringify(replay).includes(b.token));
});
