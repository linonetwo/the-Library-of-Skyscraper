export const CHALLENGE_ID = 'archive-relay/1';
const classes = ['synthetic', 'authority'];
const statuses = ['ok', 'runtime', 'timeout', 'heap', 'invalid'];
const sha256 = /^[0-9a-f]{64}$/;
const string = value => typeof value === 'string' && value.trim().length > 0;
const integer = (value, min = 0, max = Number.MAX_SAFE_INTEGER) => Number.isSafeInteger(value) && value >= min && value <= max;
export function requirePractice(condition, description) {
  if (!condition) throw new TypeError(`Invalid CA-01 evidence: ${description}`);
}

export function validateManifest(m) {
  requirePractice(m?.schema === 'archive-relay-fixture/1' && m.challengeId === CHALLENGE_ID,
    'unsupported fixture schema or challenge ID');
  requirePractice(string(m.fixtureId) && integer(m.seed, Number.MIN_SAFE_INTEGER) && integer(m.tickLimit, 1)
    && integer(m.quota, 1, Math.floor(Number.MAX_SAFE_INTEGER / 4)) && string(m.courierActorId)
    && string(m.baseRoomId) && classes.includes(m.evidenceClass), 'invalid fixture fields');
}

function normalizeEvents(events, tickLimit) {
  requirePractice(Array.isArray(events), 'missing events');
  const seen = new Map();
  for (const e of events) {
    requirePractice(e && ['delivered', 'intent'].includes(e.type), 'unknown event type');
    const { type, tick, operationIndex, actorId } = e;
    requirePractice(integer(tick, 1, tickLimit) && integer(operationIndex, 1) && string(actorId), 'invalid event fields');
    const normalized = { type, tick, operationIndex, actorId };
    if (type === 'delivered') {
      requirePractice(string(e.roomId) && integer(e.units, 1), 'invalid delivery');
      Object.assign(normalized, { roomId: e.roomId, units: e.units });
    } else {
      requirePractice(string(e.intent), 'invalid intent');
      normalized.intent = e.intent;
    }
    const prior = seen.get(operationIndex);
    requirePractice(!prior || JSON.stringify(prior) === JSON.stringify(normalized), 'conflicting operation index');
    seen.set(operationIndex, normalized);
  }
  return [...seen.values()].sort((a, b) => a.tick - b.tick || a.operationIndex - b.operationIndex);
}

function validEndpoint(state, tick, actor, startsIn) {
  return state?.tick === tick && state.actorId === actor && integer(state.hp) && integer(state.cargo)
    && string(state.roomId) && typeof state.travelling === 'boolean'
    && (startsIn === undefined || state.roomId === startsIn && state.hp > 0 && !state.travelling && state.cargo === 0);
}

function gcd(a, b) {
  while (b !== 0) [a, b] = [b, a % b];
  return a;
}

// A pure scorer, not an authenticity check. Only the trusted collector may label a run authority.
export function scorePractice(manifest, transcript) {
  validateManifest(manifest);
  requirePractice(transcript?.schema === 'archive-relay-transcript/1' && transcript.challengeId === CHALLENGE_ID
    && transcript.fixtureId === manifest.fixtureId && transcript.evidenceClass === manifest.evidenceClass,
  'transcript does not match the fixture');
  const { runId, phase, participantLabel, projectHash, bundleHash, scriptStatus, platformFailure } = transcript;
  requirePractice(string(runId) && phase === 'A' && string(participantLabel)
    && typeof projectHash === 'string' && sha256.test(projectHash) && typeof bundleHash === 'string' && sha256.test(bundleHash)
    && statuses.includes(scriptStatus) && (platformFailure === undefined || typeof platformFailure === 'boolean'), 'invalid transcript metadata');
  const { tickLimit, quota, courierActorId, baseRoomId, evidenceClass } = manifest;
  requirePractice(validEndpoint(transcript.start, 0, courierActorId, baseRoomId), 'invalid initial state');
  requirePractice(validEndpoint(transcript.end, tickLimit, courierActorId), 'invalid final state');
  const events = normalizeEvents(transcript.events, tickLimit);
  if (platformFailure) return null;
  let normalizedAcceptedUnits = 0;
  let firstDeliveryTick = null;
  for (const e of events) {
    if (scriptStatus !== 'ok' || e.type !== 'delivered' || e.actorId !== courierActorId || e.roomId !== baseRoomId) continue;
    firstDeliveryTick ??= e.tick;
    normalizedAcceptedUnits += e.units;
    requirePractice(integer(normalizedAcceptedUnits), 'delivery sum exceeds integer range');
  }
  const numerator = 4 * Math.min(normalizedAcceptedUnits, quota);
  const divisor = gcd(numerator, quota);
  const { hp, cargo, roomId, travelling } = transcript.end;
  return {
    schema: 'practice-card/1',
    status: 'practice-only',
    evidenceClass,
    normalizedAcceptedUnits,
    firstDeliveryTick,
    deliveryFraction: { numerator: numerator / divisor, denominator: quota / divisor },
    safeReturnPoints: Number(firstDeliveryTick !== null && hp > 0 && cargo === 0 && roomId === baseRoomId && !travelling),
    maxPoints: 5,
  };
}
