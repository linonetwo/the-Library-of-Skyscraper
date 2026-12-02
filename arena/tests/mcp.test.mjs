import test from 'node:test';
import assert from 'node:assert/strict';
import { createServer } from 'node:http';
import { fileURLToPath } from 'node:url';
import { spawn } from 'node:child_process';
import { Client } from '../tools/node_modules/@modelcontextprotocol/sdk/dist/esm/client/index.js';
import { StdioClientTransport } from '../tools/node_modules/@modelcontextprotocol/sdk/dist/esm/client/stdio.js';

export async function connect(baseURL) {
  const client = new Client({ name: 'arena-test', version: '1.0.0' });
  const transport = new StdioClientTransport({
    command: process.execPath,
    args: [fileURLToPath(new URL('../tools/server.mjs', import.meta.url))],
    env: { ...process.env, ARENA_BASE_URL: baseURL },
    stderr: 'pipe',
  });
  let stderr = '';
  transport.stderr?.on('data', data => { stderr += data; });
  await client.connect(transport);
  return { client, transport, stderr: () => stderr };
}
export async function call(client, name, args) {
  const response = await client.callTool({ name, arguments: args });
  assert.notEqual(response.isError, true, response.content?.[0]?.text);
  return JSON.parse(response.content[0].text);
}
test('official MCP initialize, tools/list, tools/call and private credentials', async t => {
  const requests = [];
  const authority = createServer(async (req, res) => {
    let data = '';
    for await (const chunk of req) data += chunk;
    requests.push({ path: req.url, auth: req.headers.authorization, body: data ? JSON.parse(data) : null });
    res.setHeader('Content-Type', 'application/json');
    if (req.url === '/api/sessions') {
      res.end(JSON.stringify({ sessionId: 'session-1', playerId: 'p1', token: 'PRIVATE_TEST_TOKEN' }));
    } else {
      res.end(JSON.stringify({ tick: 3, events: [{ id: 1 }, { id: 2 }] }));
    }
  });
  await new Promise(resolve => authority.listen(0, '127.0.0.1', resolve));
  t.after(() => authority.close());
  const connection = await connect(`http://127.0.0.1:${authority.address().port}`);
  t.after(() => connection.client.close());
  const tools = await connection.client.listTools();
  assert.equal(tools.tools.length, 22);
  assert.equal(tools.tools.find(tool => tool.name === 'Script.publish').annotations.readOnlyHint, false);
  assert.equal(tools.tools.find(tool => tool.name === 'Script.disable').annotations.readOnlyHint, false);
  assert.equal(tools.tools.find(tool => tool.name === 'Script.listVersions').annotations.readOnlyHint, true);
  assert.equal(tools.tools.find(tool => tool.name === 'Script.getState').annotations.readOnlyHint, true);
  assert.equal(tools.tools.find(tool => tool.name === 'Script.getVersion').annotations.readOnlyHint, true);
  assert.equal(tools.tools.find(tool => tool.name === 'Script.rollback').annotations.readOnlyHint, false);
  assert(tools.tools.find(tool => tool.name === 'Simulation.step').description.includes('Online'));
  const commands = tools.tools.find(tool => tool.name === 'Simulation.command').inputSchema.properties.command;
  assert(JSON.stringify(commands).includes('assignTasks'));

  const created = await call(connection.client, 'Session.create', { mode: 'training', seed: 42 });
  assert.equal(created.playerId, 'p1');
  assert.equal(created.token, undefined);
  const snapshot = await call(connection.client, 'Session.getState', { handle: created.handle });
  assert.equal(snapshot.tick, 3);
  assert.equal(requests[1].auth, 'Bearer PRIVATE_TEST_TOKEN');
  const events = await call(connection.client, 'Replay.getEvents', { handle: created.handle, afterId: 1 });
  assert.equal(events.retainedOnly, true);
  assert.deepEqual(events.events, [{ id: 2 }]);
  const missing = await connection.client.callTool({ name: 'Session.getState', arguments: { handle: 'not-known' } });
  assert.equal(missing.isError, true);
  assert.equal(requests.length, 3);
  assert(!connection.stderr().includes('PRIVATE_TEST_TOKEN'));
  const invalid = await connection.client.callTool({ name: 'Simulation.step', arguments: { handle: created.handle, ticks: 121 } });
  assert.equal(invalid.isError, true);
  assert.equal(requests.length, 3);
  const files = { 'main.ts': 'export function decide() { return { intents: [] }; }' };
  await call(connection.client, 'Script.publish', { handle: created.handle, files });
  assert.deepEqual(requests[3], {
    path: '/api/sessions/session-1/scripts/publish',
    auth: 'Bearer PRIVATE_TEST_TOKEN',
    body: { files },
  });
  await call(connection.client, 'Script.disable', { handle: created.handle });
  assert.deepEqual(requests[4], {
    path: '/api/sessions/session-1/scripts/disable',
    auth: 'Bearer PRIVATE_TEST_TOKEN',
    body: {},
  });
  await call(connection.client, 'Script.listVersions', { handle: created.handle });
  await call(connection.client, 'Script.getVersion', { handle: created.handle, sourceHash: 'version-a' });
  await call(connection.client, 'Script.rollback', { handle: created.handle, sourceHash: 'version-a' });
  assert.deepEqual(requests.slice(5).map(({ path, body }) => ({ path, body })), [
    { path: '/api/sessions/session-1/scripts/versions', body: null },
    { path: '/api/sessions/session-1/scripts/versions/version-a', body: null },
    { path: '/api/sessions/session-1/scripts/rollback', body: { sourceHash: 'version-a' } },
  ]);
  await call(connection.client, 'Script.getState', { handle: created.handle });
  assert.equal(requests.at(-1).path, '/api/sessions/session-1/scripts/state');
  assert.equal(requests.at(-1).auth, 'Bearer PRIVATE_TEST_TOKEN');
  assert.equal(requests.at(-1).body, null);
  for (const kind of ['gather', 'build', 'guard', 'return']) {
    const command = { type: 'task', actorId: 'p1-scout', kind, target: 'room-3', ...(kind === 'build' ? { buildingKind: 'warehouse' } : {}) };
    await call(connection.client, 'Simulation.command', { handle: created.handle, command });
    assert.deepEqual(requests.at(-1).body, command);
  }

});
test('tactical scenario and commands cross the official SDK transport with private handles', async t => {
  const received=[];
  const authority=createServer(async(req,res)=>{
    let raw=''; for await(const chunk of req)raw+=chunk;
    received.push({path:req.url,auth:req.headers.authorization,body:JSON.parse(raw)});
    res.setHeader('Content-Type','application/json');
    res.end(JSON.stringify(req.url==='/api/sessions'?{sessionId:'tactical',playerId:'p1',token:'TACTICAL_PRIVATE'}:{accepted:true}));
  });
  await new Promise(resolve=>authority.listen(0,'127.0.0.1',resolve));t.after(()=>authority.close());
  const {client}=await connect(`http://127.0.0.1:${authority.address().port}`);t.after(()=>client.close());
  const {handle}=await call(client,'Session.create',{mode:'online',seed:42,scenarioId:'seal-contest'});
  assert.deepEqual(received[0].body,{mode:'online',seed:42,scenarioId:'seal-contest'});
  for(const command of [
    {type:'attack',actorId:'p1-guard'},
    {type:'attack',actorId:'p1-guard',targetId:'enemy-b'},
    {type:'repair',actorId:'p1-scout',buildingId:'warehouse-1'},
    {type:'claim',actorId:'p1-scout',roomId:'seal-room'},
    {type:'cast',actorId:'p1-guard',skillId:'ink-strike',targetId:'enemy-b'},
  ]){
    await call(client,'Simulation.command',{handle,command});
    assert.deepEqual(received.at(-1).body,command);assert.equal(received.at(-1).auth,'Bearer TACTICAL_PRIVATE');
  }
  const count=received.length;
  for(const command of [{type:'cast',actorId:'p1-guard',skillId:'invented',targetId:'enemy-b'},{type:'repair',actorId:'p1-scout',roomId:'room-1'}]){
    const response=await client.callTool({name:'Simulation.command',arguments:{handle,command}});assert(response.isError);
  }
  assert.equal(received.length,count);
});

test('equip optional wardrobe fields cross MCP without changing legacy requests', async t => {
  const received=[]; const authority=createServer(async(req,res)=>{let raw='';for await(const chunk of req)raw+=chunk;received.push(JSON.parse(raw));res.setHeader('Content-Type','application/json');res.end(JSON.stringify(req.url==='/api/sessions'?{sessionId:'wardrobe',playerId:'p1',token:'private'}:{accepted:true}));});
  await new Promise(resolve=>authority.listen(0,'127.0.0.1',resolve));t.after(()=>authority.close());
  const {client}=await connect(`http://127.0.0.1:${authority.address().port}`);t.after(()=>client.close());const {handle}=await call(client,'Session.create',{mode:'training'});
  const appearance={outfit:'scholar',hair:'ivory',weapon:false};
  for(const extra of [{},{top:'ink',mantle:false},{top:'field',mantle:true},{mantle:false},{top:'ink'}]){const command={type:'equip',actorId:'p1-scout',appearance:{...appearance,...extra}};await call(client,'Simulation.command',{handle,command});assert.deepEqual(received.at(-1),command);}
  const count=received.length;for(const extra of [{top:'other'},{mantle:'false'},{top:null},{unexpected:true}]){const result=await client.callTool({name:'Simulation.command',arguments:{handle,command:{type:'equip',actorId:'p1-scout',appearance:{...appearance,...extra}}}});assert.equal(result.isError,true);}
  assert.equal(received.length,count);
});

test('MCP refuses non-HTTP URLs and URL credentials before transport starts', async () => {
  for (const baseURL of ['file:///tmp/arena', 'ftp://example.com', 'http://user:secret@localhost:8787', 'http://localhost:8787/api']) {
    const child = spawn(process.execPath, [fileURLToPath(new URL('../tools/server.mjs', import.meta.url))], {
      env: { ...process.env, ARENA_BASE_URL: baseURL }, stdio: ['pipe', 'pipe', 'pipe'],
    });
    let output = '';
    child.stdout.on('data', data => { output += data; });
    child.stderr.resume();
    const code = await new Promise((resolve, reject) => { child.on('exit', resolve); child.on('error', reject); });
    assert.notEqual(code, 0);
    assert.equal(output, '');
  }
});

test('configured origins support public HTTP and HTTPS without leaking credentials in errors', async () => {
  const { serviceOrigin } = await import('../tools/origins.mjs');
  for (const value of ['https://arena.example.com', 'http://arena.example.com:8787']) assert.equal(serviceOrigin(value, 'ARENA_BASE_URL'), value);
  assert.throws(() => serviceOrigin('http://user:SECRET@example.com', 'ARENA_BASE_URL'), error => !error.message.includes('SECRET'));
});
