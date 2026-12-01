# CA-01 藏签接力 · practice only

The fixed preview uses First Expedition, seed 101, one courier, two allowed source rooms, the room-0 warehouse, a six-unit quota and exactly 180 paused ticks. The two hand-written TypeScript projects show how an empty-cargo delivery request differs from a committed partial delivery. This pilot has no model entries, rankings, stage B, or hidden fixtures.

From the repository root, with the existing Rust authority, TypeScript toolchain and V8 runner configured as described in the [server README](../../server/README.md):

```sh
node arena/tools/code-arena/practice.mjs synthetic arena/tools/code-arena/contract-example.json
export ARENA_CODE_AUTHORITY_URL=http://127.0.0.1:8787
node arena/tools/code-arena/practice.mjs collect starter > starter.json
node arena/tools/code-arena/practice.mjs collect reference > reference.json
node --test arena/tools/code-arena/practice.test.mjs
```

`collect` accepts either example name or a local project JSON with `entry` and a `files` map. Each invocation creates a new private training session, publishes once at tick zero and steps exactly to the deadline. It accepts replay data only from the authenticated local authority session it created. The collector checks the initial world hash and correlates the replay and timeline at each operation. It credits a warehouse deposit only when Rust's report and player material counters agree with the courier's cargo reduction and the committed delivery cue. A locally trusted collector is still required: the digests link artifacts and do not authenticate an independent issuer.

A run exports `{manifest, transcript, card, source}`. The UI reads `card` using the `practice-card/1` schema; each `transcript.events` delivery carries the tick and `operationIndex` of the matching `source.timeline.frames` entry. Keep the full output for audit; it includes project, compiler bundle and raw replay/timeline linked by SHA-256 digests. A null card means platform failure. The current replay format loses structured worker failure kinds; ambiguous failures also receive no card. File input in the CLI is accepted only as synthetic evidence. The pure `scorePractice(manifest, transcript)` function checks contract consistency and returns a rational delivery score out of four plus a safety point, without determining provenance.

Omit the environment variable to run just the offline checks. With a live server the comparison runs both scripts on the same frozen input and expects the reference to deposit four units at tick 24, resulting in 8/3 delivery points and one safety point.
