import { McpServer } from '@modelcontextprotocol/sdk/server/mcp.js';
import { StdioServerTransport } from '@modelcontextprotocol/sdk/server/stdio.js';
import { z } from 'zod';
import { randomUUID } from 'node:crypto';
import { registerBrowserTools } from './browser.mjs';

import { serviceOrigin } from './origins.mjs';
import { seasonAuth } from './season-auth.mjs';

const base = serviceOrigin(process.env.ARENA_BASE_URL ?? 'http://127.0.0.1:8787', 'ARENA_BASE_URL');
const admission = seasonAuth(process.env.ARENA_SEASON_AUTH_FILE, base);
const sessions = new Map();
const server = new McpServer({ name: 'skyscraper-arena', version: '0.1.0' });
const identifier = z.string().min(1).max(128);
const handleSchema = { handle: identifier.describe('Opaque local handle returned by Session.create/join; not a player credential.') };
const commandSchema = z.discriminatedUnion('type', [
  z.object({ type: z.literal('task'), actorId: identifier, target: identifier, kind: z.enum(['gather', 'build', 'guard', 'return']), buildingKind: z.enum(['warehouse', 'tower', 'catalog']).optional() }).strict(),
  z.object({ type: z.literal('equip'), actorId: identifier, appearance: z.object({
    outfit: z.enum(['scholar', 'warden']), hair: z.enum(['ivory', 'midnight']), weapon: z.boolean(),
    top: z.enum(['ink', 'field']).optional(), mantle: z.boolean().optional(),
  }).strict() }).strict(),
  z.object({ type: z.literal('move'), actorId: identifier, roomId: identifier }).strict(),
  ...['gather', 'deliver', 'capture'].map(type => z.object({ type: z.literal(type), actorId: identifier }).strict()),
  z.object({type:z.literal('attack'),actorId:identifier,targetId:identifier.optional()}).strict(),
  z.object({type:z.literal('repair'),actorId:identifier,buildingId:identifier}).strict(),
  z.object({type:z.literal('claim'),actorId:identifier,roomId:identifier}).strict(),
  z.object({type:z.literal('cast'),actorId:identifier,skillId:z.literal('ink-strike'),targetId:identifier}).strict(),
  z.object({ type: z.literal('build'), roomId: identifier, kind: z.enum(['tower', 'catalog']) }).strict(),
  z.object({ type: z.literal('rule'), preset: z.enum(['gather', 'defend', 'explore']), retreatHp: z.number().int().min(0).max(100), assignTasks: z.boolean().optional() }).strict(),
]);
async function request(path, body, token, { method = body === undefined ? 'GET' : 'POST', timeout = 10000, headers } = {}) {
  const response = await fetch(new URL(path, base), {
    method,
    headers: { ...headers, ...(body === undefined ? {} : { 'Content-Type': 'application/json' }), ...(token ? { Authorization: `Bearer ${token}` } : {}) },
    body: body === undefined ? undefined : JSON.stringify(body),
    signal: AbortSignal.timeout(timeout),
    redirect: 'error',
  });
  if (!response.ok) {
    // Do not propagate arbitrary HTTP content which might contain credentials.
    throw new Error(`Arena authority rejected request (HTTP ${response.status})`);
  }
  return response.json();
}
function credentials(handle) {
  const credential = sessions.get(handle);
  if (!credential) throw new Error('Unknown session handle; create or join a session first');
  return credential;
}
function sessionPath(credential, suffix) {
  return `/api/sessions/${encodeURIComponent(credential.sessionId)}/${suffix}`;
}
async function saveSession(path, body) {
  const credential = await request(path, body);
  const handle = randomUUID();
  sessions.set(handle, credential);
  return { handle, sessionId: credential.sessionId, playerId: credential.playerId };
}
async function state(handle) {
  const credential = credentials(handle);
  return request(sessionPath(credential, 'state'), undefined, credential.token);
}
async function command(handle, input) {
  const credential = credentials(handle);
  return request(sessionPath(credential, 'commands'), input, credential.token);
}
function tool(name, description, inputSchema, run, readOnly = false) {
  server.registerTool(name, {
    description, inputSchema,
    annotations: { readOnlyHint: readOnly, destructiveHint: !readOnly, openWorldHint: false },
  }, async args => {
    try {
      return { content: [{ type: 'text', text: JSON.stringify(await run(args)) }] };
    } catch (error) {
      // Fixed SDK/API messages only, no stack or credentials on stdout.
      const message = error.message?.startsWith('Arena authority rejected')
        || error.message?.startsWith('Unknown session handle')
        || error.message?.startsWith('Unknown season handle')
        ? error.message : 'Arena request failed; check the configured authority is running';
      return { isError: true, content: [{ type: 'text', text: message }] };
    }
  });
}
const seats = new Map();
const seatSchema = { handle: identifier.describe('Opaque local handle from Season.join, valid in this MCP process only.') };
function seasonRequest(handle, suffix, body, options) {
  const seat = seats.get(handle);
  if (!seat) throw new Error('Unknown season handle; join a season first');
  return request(`/api/seasons/${encodeURIComponent(seat.seasonId)}/${suffix}`, body, seat.token, options);
}
tool('Season.list', 'List seasons, clocks, occupancy and next opening.', {}, () => request('/api/seasons'), true);
tool('Season.join', 'Anonymous: take a new seat. Edge: join or reclaim the configured account’s seat even when full. Reuse the handle after a transient connection failure.',
  { seasonId: identifier.regex(/^[\w-]+$/) }, async ({ seasonId }) => {
    if (admission && (await request('/api/seasons')).joinMode !== 'edge')
      throw new Error('Arena authority rejected formal join: expected an edge gateway');
    const reply = await request(`/api/seasons/${encodeURIComponent(seasonId)}/join`, undefined, undefined,
      { method: 'POST', headers: admission });
    const { playerId, token } = z.object({ seasonId: z.literal(seasonId), playerId: identifier, token: z.string().min(1) }).parse(reply);
    const handle = randomUUID();
    seats.set(handle, { seasonId, token });
    return { handle, seasonId, playerId };
  });
tool('Season.state', 'Read this seat’s visible rooms, actors, standings, events and script status. Poll at season.tickSeconds.',
  seatSchema, ({ handle }) => seasonRequest(handle, 'state'), true);
tool('Season.hall', 'Read a visible room’s full hall at one tick: floors, geometry, furniture and actors in millimetres. Refresh with Season.state; rooms outside squad sight return 404.',
  { ...seatSchema, roomId: identifier.regex(/^pcg:-?\d+:-?\d+$/).describe('Visible rooms[].id from Season.state, e.g. pcg:4:0.') },
  ({ handle, roomId }) => seasonRequest(handle, `rooms/${encodeURIComponent(roomId)}/hall`), true);
tool('Season.timeline', 'Read recent decisions for this seat, oldest first within each page. Pass nextBeforeTick as beforeTick for older frames; gaps mark missing history. Unavailable after archival.',
  { ...seatSchema, beforeTick: z.number().int().min(0).max(Number.MAX_SAFE_INTEGER).optional(),
    limit: z.number().int().min(1).max(24).optional() },
  ({ handle, beforeTick, limit }) => {
    const query = new URLSearchParams();
    if (beforeTick !== undefined) query.set('beforeTick', String(beforeTick));
    if (limit !== undefined) query.set('limit', String(limit));
    return seasonRequest(handle, query.size ? `timeline?${query}` : 'timeline');
  }, true);
tool('Season.report', 'Read this seat’s score breakdown, closed phases and standings. Reuse the same handle after archival, even when state and timeline return 404.',
  seatSchema, ({ handle }) => seasonRequest(handle, 'report'), true);
tool('Season.plan', 'Switch from script to preset. Target a visible room or omit for automatic selection. Omit study or pass null to stop research. Returns state including economy.',
  { ...seatSchema, preset: z.enum(['gather', 'expand', 'defend']), target: identifier.nullable().optional(),
    study: z.enum(['logistics', 'construction', 'catalog', 'combat', 'chant']).nullable().optional() },
  ({ handle, preset, target = null, study }) => seasonRequest(handle, 'plan', { preset, target, study }));
const seasonProject = { ...seatSchema, files: z.record(z.string(), z.string()), entry: z.string().optional() };
function submitProject(path, { handle, files, entry = 'main.ts' }) {
  return seasonRequest(handle, path, { files, entry }, { timeout: 45000 });
}
tool('Season.preview', 'Compare the active preset or rule and a TypeScript draft on one tick. Read active/draft orders by actor ID and check each side’s error. Does not publish or commit memory.',
  seasonProject, args => submitProject('scripts/preview', args), true);
tool('Season.publish', 'Compile and activate a TypeScript decide(ctx) rule for subsequent ticks. Returns state; check script.lastError.',
  seasonProject, args => submitProject('scripts', args));
tool('Season.source', 'Read this seat’s active TypeScript project or null.',
  seatSchema, ({ handle }) => seasonRequest(handle, 'scripts'), true);
const versionSchema = { ...seatSchema, sourceHash: identifier.regex(/^[\w-]+$/).describe('A sourceHash from Season.versions for this seat.') };
tool('Season.versions', 'List this seat’s 12 most recently used distinct rules and activeSourceHash (null on preset).',
  seatSchema, ({ handle }) => seasonRequest(handle, 'scripts/versions'), true);
tool('Season.version', 'Read metadata and the original TypeScript project for a retained rule, without activating it.',
  versionSchema, ({ handle, sourceHash }) => seasonRequest(handle, `scripts/versions/${encodeURIComponent(sourceHash)}`), true);
tool('Season.rollback', 'Activate a retained rule next tick without rewinding the season. Switching versions resets script memory. Returns state.',
  versionSchema, ({ handle, sourceHash }) => seasonRequest(handle, 'scripts/rollback', { sourceHash }));

tool('Session.create', 'Create an isolated training session or an online room. Credentials stay in MCP process memory; returned handle expires when this process exits.',
  { mode: z.enum(['training', 'online']), scenarioId:z.enum(['first-expedition','seal-contest']).optional(), seed: z.number().int().min(0).max(Number.MAX_SAFE_INTEGER).optional() },
  args => saveSession('/api/sessions', args));
tool('Session.join', 'Join an existing online room as a new player. Training rooms are private. This is not reconnect: reuse the same handle to reconnect.',
  { sessionId: identifier }, args => saveSession(`/api/sessions/${encodeURIComponent(args.sessionId)}/join`, {}));
tool('Session.getState', 'Get authoritative state for this handle, including actors, map, rules, and outcome.', handleSchema, args => state(args.handle), true);
tool('Simulation.command', 'Issue a player action. The authority validates ownership, resources, adjacency and game phase. No direct state mutation.',
  { ...handleSchema, command: commandSchema }, args => command(args.handle, args.command));
tool('Simulation.pause', 'Training ONLY: pause/resume the local simulation. Online clock control is forbidden and rejected by the authority.',
  { ...handleSchema, paused: z.boolean() }, args => command(args.handle, { type: 'pause', paused: args.paused }));
tool('Simulation.step', 'Training ONLY: advance 1–120 ticks while paused. Online clock control is forbidden and rejected by the authority.',
  { ...handleSchema, ticks: z.number().int().min(1).max(120) }, args => command(args.handle, { type: 'step', ticks: args.ticks }));
tool('Simulation.reset', 'Training ONLY: reset to the original seed and pause. Credentials survive. Online reset is forbidden and rejected by the authority.',
  handleSchema, args => command(args.handle, { type: 'reset' }));
const scriptDescriptions = {
  compile: 'Compile TypeScript source files with the arena SDK; return diagnostics, bundle and source map.',
  preview: 'Run a TypeScript rule in independent V8 against the current player snapshot; return decision intents.',
  publish: 'Compile and bind a TypeScript rule to this player. Subsequent authority ticks execute its decisions.',
};
for (const [operation, description] of Object.entries(scriptDescriptions)) {
  tool(`Script.${operation}`, description,
  { ...handleSchema, files: z.record(z.string(), z.string()), entry: z.string().optional() },
  async ({ handle, files, entry }) => {
    const credential = credentials(handle);
    return request(sessionPath(credential, `scripts/${operation}`), { files, entry }, credential.token);
  }, operation !== 'publish');
}
tool('Script.disable', 'Remove this player’s published TypeScript rule and resume the selected action preset.',
  handleSchema, async ({ handle }) => {
    const credential = credentials(handle);
    return request(sessionPath(credential, 'scripts/disable'), {}, credential.token);
  });
tool('Script.getState', 'Read your active source hash, version memory and shared task queue.',
  handleSchema, async ({ handle }) => {
    const credential = credentials(handle);
    return request(sessionPath(credential, 'scripts/state'), undefined, credential.token);
  }, true);
tool('Script.listVersions', 'List this player’s published source versions and active version hash.',
  handleSchema, async ({ handle }) => {
    const credential = credentials(handle);
    return request(sessionPath(credential, 'scripts/versions'), undefined, credential.token);
  }, true);
tool('Script.getVersion', 'Read a published version and its original multi-file TypeScript project.',
  { ...handleSchema, sourceHash: identifier }, async ({ handle, sourceHash }) => {
    const credential = credentials(handle);
    return request(sessionPath(credential, `scripts/versions/${encodeURIComponent(sourceHash)}`), undefined, credential.token);
  }, true);
tool('Script.rollback', 'Activate one of this player’s published versions for subsequent simulation ticks.',
  { ...handleSchema, sourceHash: identifier }, async ({ handle, sourceHash }) => {
    const credential = credentials(handle);
    return request(sessionPath(credential, 'scripts/rollback'), { sourceHash }, credential.token);
  });
tool('Replay.getEvents', 'Read retained diagnostic events after an optional event ID. Only the latest 100 are retained; this is NOT a complete or persistent replay. IDs restart on training reset.',
  { ...handleSchema, afterId: z.number().int().min(0).optional() }, async args => {
    const snapshot = await state(args.handle);
    return { retainedOnly: true, persistent: false, tick: snapshot.tick, firstRetainedId: snapshot.events[0]?.id ?? null,
      events: snapshot.events.filter(event => event.id > (args.afterId ?? 0)) };
  }, true);
tool('Replay.export', 'Export the bounded versioned command recording and final snapshot. Private checkpoints retain recordings across restarts; public exports contain gameplay data only.',
  handleSchema, async args => {
    const credential = credentials(args.handle);
    return request(sessionPath(credential, 'replay'), undefined, credential.token);
  }, true);
registerBrowserTools(server);
await server.connect(new StdioServerTransport());
