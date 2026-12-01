# M0.1 public tower study API

Stacked on reviewed PR #213, exact source
`64062928ceefbba4cb27f86005c51e5c41a7d682`. The schema, fixture and prior
geometry readers are unchanged. This is a synthetic QA display source, not a
competitive session, generated match, authoritative movement or M1 sign-off.

Set `ARENA_TOWER_STUDY=1` when starting the arena server to enable
`GET /api/studies/tower/well-m0`. With the switch unset or any other value, the
route is absent (404). It is a public fixture and takes no credentials, seed,
player identity or live-session input. POST is unsupported (405).

The server decodes and validates the embedded typed horizontal/box map at
startup when enabled, and holds one immutable `Arc<TowerStudy>` in a `OnceLock`.
Each response contains:

```ts
{
  kind: 'towerStudy',
  mapInstanceId: 'study:well-m0:' + geometryHash,
  geometryHash: string,
  map: TowerMap, // unchanged #213 schema-v1 wire
  subjectPoses: Array<{ id: string, roomId: string, surfaceId: string,
    point: { x: number, y: number, z: number } }>,
  viewScope: 'public-fixture'
}
```

Subjects are the fixture's A/B and on/under-bridge markers, with room IDs resolved
from their actual supporting surfaces. They are read-only QA subjects, not
Session actors. The `study:` ID namespace must never identify a real match.
Legacy session snapshots, HTTP/WS, player authorization and seed behavior are
unchanged. There is no session creation, routing, replay or persistence API here.

## Whole-fixture canonical identity v1

The UTF-8 JSON has no insignificant whitespace. Object keys and semantic IDs use
ASCII order. All numeric values must be JavaScript-safe integers. Standard JSON
string escaping applies. The normalized document includes every fixture field,
including `id`, markers and `visualRef`; it is a reproducible-instance hash, not
an abstract physics hash with decorations removed.

Only these top-level collections sort by `id`: `floors`, `zones`, `regions`,
`rooms`, `volumes`, `surfaces`, `solids`, `portals`, `slots`, `spawnSeats`, `markers`.
Reference arrays named `floorIds`, `volumeIds`, `objectiveRefs`, `roomIds`,
`entranceRefs`, `slotRefs` sort by ASCII string. `footprintRuns` and `cellsOrStrip`
sort by `(v,uMin,uMax)`; `edgeCells` sorts by `(v,u)`. All other arrays keep their
semantic order. Future route/stage sequences must not be automatically sorted.
No observer, socket, slot sampling or process identity enters this document.

The fixed golden is 12,155 canonical bytes, SHA-256
`d785052b51a2343edb1f2ffe8ad5794665852bf9aa91c8dd8bdcf143d3dc778d`.
Rust `tower::identity` and browser-capable TS `tower/mapIdentity.ts` independently
recompute it. `identity-v1-golden.json` is the shared acceptance constant.

Validation from repository root:

```sh
cargo test --manifest-path arena/server/Cargo.toml --test tower_identity --test tower_study_api
node --test arena/client/tests/tower-identity.test.mjs arena/client/tests/tower-geometry.test.mjs
```

The HTTP test starts isolated real server processes on ephemeral ports and proves
the switch, read-only method, stable public response and no dependence on an
unrelated session/seed/token. It never contacts a deployed service.
