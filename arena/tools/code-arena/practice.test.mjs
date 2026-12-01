import assert from 'node:assert/strict';
import { readFile } from 'node:fs/promises';
import { test } from 'node:test';
import { collectPractice } from './authority.mjs';
import { examples } from './examples.mjs';
import { scorePractice } from './score.mjs';

const json = async name => JSON.parse(await readFile(new URL(name, import.meta.url), 'utf8'));

test('the published contract counts one committed delivery, not the intent or duplicate', async () => {
  const { manifest, transcript, expected } = await json('./contract-example.json');
  assert.deepEqual(scorePractice(manifest, transcript), expected);
  assert.deepEqual(scorePractice(manifest, { ...transcript, events: [...transcript.events].reverse() }), expected);
  const firstAttempt = scorePractice(manifest, { ...transcript, events: transcript.events.slice(0, 1) });
  assert.equal(firstAttempt.normalizedAcceptedUnits, 0);
  assert.equal(firstAttempt.safeReturnPoints, 0);
});

test('the deadline accepts a commitment on the last tick and rejects corrupted evidence', async () => {
  const { manifest, transcript } = await json('./contract-example.json');
  const delivery = { ...transcript.events[1], tick: manifest.tickLimit };
  assert.equal(scorePractice(manifest, { ...transcript, events: [delivery] }).firstDeliveryTick, manifest.tickLimit);
  assert.throws(() => scorePractice(manifest, { ...transcript, events: [{ ...delivery, tick: manifest.tickLimit + 1 }] }), /invalid event fields/);
  assert.throws(() => scorePractice(manifest, { ...transcript, events: [delivery, { ...delivery, units: delivery.units + 1 }] }), /conflicting operation index/);
  assert.throws(() => scorePractice(manifest, { ...transcript, evidenceClass: 'authority' }), /does not match/);
});

test('participant failure has zero credit; platform failure has no card', async () => {
  const { manifest, transcript } = await json('./contract-example.json');
  for (const scriptStatus of ['runtime', 'timeout', 'heap', 'invalid']) {
    const card = scorePractice(manifest, { ...transcript, scriptStatus });
    assert.equal(card.normalizedAcceptedUnits, 0);
    assert.equal(card.firstDeliveryTick, null);
    assert.equal(card.safeReturnPoints, 0);
  }
  assert.equal(scorePractice(manifest, { ...transcript, platformFailure: true }), null);
});

const authorityUrl = process.env.ARENA_CODE_AUTHORITY_URL;
test('same frozen tick window: a V8 deliver intent earns zero until Rust commits the deposit', {
  skip: !authorityUrl && 'set ARENA_CODE_AUTHORITY_URL to a local authority with the V8 worker',
}, async () => {
  const manifest = await json('./fixture-101.json');
  const run = label => collectPractice({ authorityUrl, manifest, project: examples[label], participantLabel: label });
  const starter = await run('starter');
  const reference = await run('reference');
  assert.notEqual(starter.transcript.runId, reference.transcript.runId);
  assert.equal(starter.transcript.provenance.inputHash, reference.transcript.provenance.inputHash);
  assert.equal(starter.transcript.scriptStatus, 'ok');
  assert.equal(reference.transcript.scriptStatus, 'ok');
  assert.equal(starter.source.replay.operations[2].decisions[0].intents[0].type, 'deliver');
  assert.equal(starter.card.normalizedAcceptedUnits, 0);
  assert.equal(starter.card.safeReturnPoints, 0);
  assert.equal(reference.card.normalizedAcceptedUnits, 4);
  assert.equal(reference.card.firstDeliveryTick, 24);
  assert.equal(reference.card.safeReturnPoints, 1);
  assert.deepEqual(reference.card.deliveryFraction, { numerator: 8, denominator: 3 });
  const [delivery] = reference.transcript.events;
  assert.equal(reference.source.timeline.frames[delivery.operationIndex].tick, 24);
});
