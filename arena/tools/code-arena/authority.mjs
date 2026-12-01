import { createHash } from 'node:crypto';
import { CHALLENGE_ID, requirePractice as requireEvidence, scorePractice, validateManifest } from './score.mjs';

function canonical(value) {
  if (Array.isArray(value)) return '[' + value.map(canonical).join(',') + ']';
  if (value && typeof value === 'object') {
    return '{' + Object.keys(value).sort().map(key => JSON.stringify(key) + ':' + canonical(value[key])).join(',') + '}';
  }
  return JSON.stringify(value);
}

const digest = value => createHash('sha256').update(canonical(value)).digest('hex');

function failureStatus(failure) {
  if (failure === undefined) return 'ok';
  // This replay format retains only the worker's error message. Unclassified
  // failures receive no card rather than blaming the participant for worker IO.
  if (failure === 'Rule execution exceeded its tick budget') return 'timeout';
  if (failure === 'Rule execution reached its V8 heap budget') return 'heap';
  if (/^(?:invalid script intents or owner$|memory quota exceeded$|task patch quota exceeded$|task quota exceeded$|script output: )/.test(failure)) return 'invalid';
  if (/^(?:Uncaught |Error: |TypeError: |RangeError: |ReferenceError: )/.test(failure)) return 'runtime';
  return 'platform';
}

// Private normalization boundary: never accepts uploaded recordings. Only
// invoked with the authenticated responses fetched by collectPractice below.
function adapt(manifest, { replay, timeline, project, bundle, playerId, participantLabel }) {
  const { seed, tickLimit, courierActorId, baseRoomId } = manifest;
  const { sessionId, operations } = replay;
  const { frames } = timeline;
  requireEvidence(replay.version === 2 && replay.simulationVersion === manifest.simulationVersion
    && replay.mapVersion === manifest.mapVersion && replay.mode === 'training'
    && replay.seed === seed && replay.scenarioId === manifest.scenarioId && timeline.sessionId === sessionId,
  'recording does not match the frozen authority scenario');
  requireEvidence(operations.length === tickLimit + 2 && frames.length === operations.length + 1
    && operations[0].type === 'join' && operations[0].playerId === playerId
    && operations[1].type === 'scriptPublication' && operations[1].playerId === playerId
    && operations[1].script?.publishedAtTick === 0 && operations[1].script?.sourceHash === bundle.sourceHash,
  'recording must start with one join and one publication, then scripted ticks only');
  for (const [i, frame] of frames.entries()) {
    requireEvidence(frame.operationIndex === i && frame.tick === Math.max(0, i - 2)
      && frame.snapshot.tick === frame.tick && frame.snapshot.sessionId === sessionId
      && frame.snapshot.paused, 'non-contiguous or foreign authority frames');
  }
  requireEvidence(digest(frames.at(-1).snapshot) === digest(replay.finalSnapshot), 'final replay does not match timeline');
  const initial = frames[2].snapshot;
  const initialDigest = digest({
    rooms: initial.rooms, buildings: initial.buildings, actors: initial.actors,
    enemies: initial.enemies, scenario: initial.scenario, tactics: initial.tactics ?? null,
    worldMap: initial.worldMap, scenarioConfig: initial.scenarioConfig,
  });
  requireEvidence(initialDigest === manifest.initialWorldHash, `frozen initial world mismatch (observed ${initialDigest})`);

  const actor = snapshot => {
    const matches = snapshot.actors.filter(a => a.id === courierActorId && a.owner === playerId);
    requireEvidence(matches.length === 1, 'courier is absent or ambiguous');
    return matches[0];
  };
  const endpoint = snapshot => {
    const a = actor(snapshot);
    return { tick: snapshot.tick, actorId: a.id, hp: a.hp, cargo: a.cargo, roomId: a.roomId, travelling: a.travel != null };
  };
  let scriptStatus = 'ok';
  let platformFailure = false;
  const events = [];
  const actions = new Set(manifest.allowedActions);
  for (let operationIndex = 3; operationIndex < frames.length; operationIndex++) {
    const operation = operations[operationIndex - 1];
    requireEvidence(operation.type === 'scriptAdvance' && operation.runtimeValidated === true
      && operation.decisions?.length === 1, 'non-runtime or out-of-scope operation');
    const [decision] = operation.decisions;
    requireEvidence(decision.playerId === playerId && decision.sourceHash === bundle.sourceHash, 'foreign script decision');
    const failure = failureStatus(decision.failure);
    if (failure === 'platform') platformFailure = true;
    else if (scriptStatus === 'ok' && failure !== 'ok') scriptStatus = failure;
    if (decision.intents.some(intent => intent.actorId !== courierActorId || !actions.has(intent.type)
      || (intent.type === 'move' && ![baseRoomId, ...manifest.sourceRoomIds].includes(intent.roomId)))) scriptStatus = 'invalid';

    const before = frames[operationIndex - 1].snapshot;
    const after = frames[operationIndex].snapshot;
    const tick = after.tick;
    const units = after.scenario.report.materialsDelivered - before.scenario.report.materialsDelivered;
    requireEvidence(Number.isSafeInteger(units) && units >= 0, 'material delivery counter is invalid');
    if (!units) continue;
    const courier = actor(after);
    const prior = actor(before);
    const deposits = after.actors.filter(a => a.actionCue?.kind === 'deliver' && a.actionCue.startedTick === tick);
    requireEvidence(deposits.length === 1 && deposits[0].id === courierActorId && courier.cargo === 0
      && prior.cargo === units && courier.travel == null && after.players.length === 1
      && after.players[0].id === playerId && after.players[0].materials - before.players[0].materials === units,
    'delivery counter delta cannot be attributed exclusively to the fixture courier');
    events.push({ type: 'delivered', tick, operationIndex, actorId: courierActorId, roomId: courier.roomId, units });
  }

  return {
    schema: 'archive-relay-transcript/1', challengeId: CHALLENGE_ID, fixtureId: manifest.fixtureId,
    evidenceClass: 'authority', runId: sessionId, phase: 'A', participantLabel,
    projectHash: digest(project), bundleHash: digest(bundle), scriptStatus, platformFailure,
    start: endpoint(initial), events, end: endpoint(replay.finalSnapshot),
    provenance: {
      sourceHash: bundle.sourceHash, inputHash: digest(manifest), initialWorldHash: initialDigest,
      replayHash: digest(replay), timelineHash: digest(timeline),
    },
  };
}

export async function collectPractice({ authorityUrl, manifest, project, participantLabel }) {
  validateManifest(manifest);
  requireEvidence(manifest.evidenceClass === 'authority' && manifest.tickLimit <= 180
    && Array.isArray(manifest.allowedActions) && Array.isArray(manifest.sourceRoomIds), 'not a supported authority fixture');
  const base = new URL(authorityUrl);
  requireEvidence(['localhost', '127.0.0.1', '[::1]'].includes(base.hostname)
    && base.protocol === 'http:' && !base.username && !base.password, 'select a trusted local HTTP authority');
  async function request(path, { token, body } = {}) {
    const response = await fetch(new URL(path, base), {
      method: body === undefined ? 'GET' : 'POST',
      headers: { ...(token && { authorization: `Bearer ${token}` }),
        ...(body !== undefined && { 'content-type': 'application/json' }) },
      body: body === undefined ? undefined : JSON.stringify(body),
      signal: AbortSignal.timeout(60_000), redirect: 'error',
    });
    if (!response.ok) throw new Error(`Authority ${path} returned HTTP ${response.status}`);
    return response.json();
  }
  const { sessionId, token, playerId } = await request('/api/sessions', {
    body: { mode: 'training', seed: manifest.seed, scenarioId: manifest.scenarioId },
  });
  const path = '/api/sessions/' + encodeURIComponent(sessionId);
  const publication = await request(path + '/scripts/publish', { token, body: project });
  const bundle = publication.compilation?.bundle;
  if (!bundle) throw new Error('Project did not compile: ' + JSON.stringify(publication.compilation?.diagnostics));
  requireEvidence(publication.snapshot?.tick === 0 && publication.snapshot.paused, 'authority session is not paused at tick 0');
  for (let remaining = manifest.tickLimit; remaining > 0; remaining -= 120) {
    await request(path + '/commands', { token, body: { type: 'step', ticks: Math.min(remaining, 120) } });
  }
  const [replay, timeline] = await Promise.all([
    request(path + '/replay', { token }), request(path + '/replay/timeline', { token }),
  ]);
  const transcript = adapt(manifest, { replay, timeline, project, bundle, playerId, participantLabel });
  return { manifest, transcript, card: scorePractice(manifest, transcript), source: { project, bundle, replay, timeline } };
}
