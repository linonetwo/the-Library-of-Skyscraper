import { readFileSync } from 'node:fs';
import { execFileSync } from 'node:child_process';
import { fileURLToPath } from 'node:url';
import assert from 'node:assert/strict';

export const source = readFileSync(new URL('../../../script-sdk/examples/folio-bolt.ts', import.meta.url), 'utf8');
export const context = {
  tick: 40,
  world: { folioBolt: { known: true, actorId: 'p1-guard', readyTick: 41,
    targets: [{ id: 'pve:5:0:36', x: 19200, y: 18000, z: 1600 }] } },
  player: { ink: { energy: 2, busyUntil: 41 } },
};

const chain = 'api.decorator(api.pipeline(seen))';
const mixed = source.replace('return {intents:[{type:', `return {intents:[
  {type:'gather',actorId:'p1-gatherer',priority:1},
  {type:'cast',skillId:'blink',actorId:b.actorId,targetId:'hall-step:1',priority:2},
  {type:`).replace(chain, 'api.decorator(api.pipeline(saved))') + `
let saved: any;
export function chantBlink(_: ChantInput, api: import('@skyscraper/arena-script-sdk').BlinkChantApi) {
  saved = api.observe();
  api.decorator(api.pipeline(saved));
}`;

export const cases = {
  official: source.slice(0, source.indexOf('export function chantFolioBolt')),
  authored: source,
  incomplete: source.replace(chain, 'api.pipeline(seen)'),
  cloned: source.replace(chain, 'api.decorator(api.pipeline({...seen}))'),
  reordered: source.replace(chain, 'api.decorator(seen as any); api.pipeline(seen)'),
  async: source.replace('export function chantFolioBolt', 'export async function chantFolioBolt')
    .replace('):void', '):Promise<void>'),
  thrown: source.replace(chain, 'throw Error("broken")'),
  forged: source.replace('return {intents:[{type:', `(p as any).id = 'pve:5:0:99';
  return {intents:[{type:`),
  mixed,
};

export function frame(name) {
  if (name !== 'mixed') return context;
  return { ...context, world: { ...context.world, blink: {
    actorId: 'p1-guard', known: true, readyTick: 0,
    landings: [{ id: 'hall-step:1', x: 19200, y: 18000, z: 1600 }],
  } } };
}

export function runCases(runner) {
  const names = Object.keys(cases);
  const projects = names.map(name => ({ files: { 'main.ts': cases[name] } }));
  const jsonl = (command, args, rows) => {
    const input = rows.map(row => JSON.stringify(row)).join('\n') + '\n';
    const output = execFileSync(command, args, { input, encoding: 'utf8' });
    const results = output.trim().split('\n').map(line => JSON.parse(line));
    assert.equal(results.length, rows.length);
    return results;
  };
  const compiled = jsonl(process.execPath, [fileURLToPath(new URL('../../cli.mjs', import.meta.url))], projects);
  const requests = compiled.map(({ bundle, diagnostics }, i) => {
    assert.deepEqual(diagnostics, [], JSON.stringify({ name: names[i], diagnostics }));
    return { bundle, context: frame(names[i]) };
  });
  const responses = jsonl(runner, [], requests);
  return names.map((name, i) => ({ name, project: projects[i], request: requests[i], response: responses[i] }));
}
