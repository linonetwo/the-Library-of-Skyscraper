import assert from 'node:assert/strict';
import { fileURLToPath } from 'node:url';
import { Client } from '@modelcontextprotocol/sdk/client/index.js';
import { StdioClientTransport } from '@modelcontextprotocol/sdk/client/stdio.js';

const server = fileURLToPath(new URL('./server.mjs', import.meta.url));
const transport = new StdioClientTransport({
  command: process.execPath,
  args: [server],
  env: Object.fromEntries(['ARENA_UI_URL', 'TMPDIR']
    .filter(key => process.env[key]).map(key => [key, process.env[key]])),
});
const client = new Client({ name: 'arena-active-source-smoke', version: '1.0.0' });
const call = async (name, args = {}) => {
  const result = await client.callTool({ name, arguments: args });
  assert.ok(!result.isError, `${name}: ${result.content[0].text}`);
  return JSON.parse(result.content[0].text);
};
const action = (type, args) => call('Input.action', { action: { type, ...args } });
const state = async () => (await call('Page.getState')).activeSource;
const main = 'import { hold } from "./route"; export function decide() { return hold(); }';
const source = 'export const hold = () => ({ intents: [] });';
const changed = 'export const hold = () => ({ intents: [] }); // pending draft';
await client.connect(transport);
try {
  await call('Page.open');
  await action('startTraining');
  await action('openScripts');
  assert.deepEqual((await state()).files, []);
  await action('addScriptFile', { file: 'route.ts' });
  await action('selectScriptFile', { file: 'route.ts' });
  await action('editScript', { source });
  await action('selectScriptFile', { file: 'main.ts' });
  await action('editScript', { source: main });
  await action('publishScript');
  await action('selectActiveSourceFile', { file: 'route.ts' });
  const published = await state();
  assert.ok(published.files.includes('main.ts') && published.files.includes('route.ts'));
  assert.equal(published.selectedFile, 'route.ts');
  assert.equal(published.source, source);
  assert.match(published.hashPrefix, /^[a-f0-9]{12}$/);
  assert.equal(published.draftFile, 'main.ts');

  await action('requestActiveSourceEdit');
  assert.equal((await state()).awaitingConfirmation, true);
  await action('keepActiveSourceDraft');
  assert.equal((await state()).awaitingConfirmation, false);
  assert.equal((await state()).draftFile, 'main.ts');

  await action('requestActiveSourceEdit');
  await action('confirmActiveSourceEdit');
  assert.equal((await state()).draftFile, 'route.ts');
  await action('editScript', { source: changed });
  const editing = await state();
  assert.equal(editing.source, source);
  assert.equal(editing.hashPrefix, published.hashPrefix);
  await action('undoBehaviorReplacement');
  await action('openScripts');
  const restored = await state();
  assert.equal(restored.draftFile, 'main.ts');
  assert.equal(restored.hashPrefix, published.hashPrefix);
  console.log(JSON.stringify({ verified: true, published, editing, restored }));
} finally {
  await call('Page.close').catch(() => {});
  await client.close();
}
