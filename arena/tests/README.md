Run the online TypeScript settlement regression against an already running test
server with its normal online clock and script runner enabled:

```sh
ARENA_INTEGRATION=1 ARENA_BASE_URL=http://127.0.0.1:5203 \
  node --test arena/tests/online-script-settlement.test.mjs
```

The test creates two seed-42 Seal Contest matches and swaps the holding and
yielding policies between seats. It waits for settlement, then checks the
authoritative recording for both rules and the replay timeline for contested
claims, withdrawal, capture, and the winner. Each version archive is read with
its owner's credentials. Tokens stay in memory and no artifacts are written.
