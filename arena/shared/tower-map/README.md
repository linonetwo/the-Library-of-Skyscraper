# Tower M0 geometry contract (v0.8 development gate)

Implements the M0 horizontal-surface / axis-aligned-solid subset of Astra's
2026-12-01 [map design](../../../../arena-dec01-design/map-design.md) and
[implementation gates](../../../../arena-dec01-design/map-tasks.md).
These design documents are review inputs maintained outside this repository.
This three-floor well is a golden development fixture; the product target remains
six floors and 14,000–22,000 walkable cells.

`fixture-well.json` is consumed directly by `client/src/tower/mapTypes.ts`.
`worldGeometry.ts` supplies reusable slab/box intersections and exact standing
support for that data. `tower-geometry.test.mjs` exercises these production readers.
Coordinates, plane heights and thickness are integer millimetres. RLE cells are
sorted by `(v,uMin)` and use `[uMin,uMax)`; cell centres are integer metres,
cell bounds are centre ±500mm. Slabs extend down from their standing plane.
Room footprints denote ownership envelopes, not filled slabs. The F1 well is
absent slab, with a separate two-cell-wide bridge. The geometry queries accept
only this explicitly labelled M0 subset; ramp primitives require a schema update.

F2 preserves the real well hole, so an uncut exterior ray reaches F1/F0. A=(11000,12000,0), B=(12000,10000,0); uncut F1
blocks A and exposes B. Shared XY marker anchors have distinct surface IDs.
`supportAt` requires the exact standing Z; it does not drop a point to any floor.
Ray intersections return floating query coordinates while source geometry remains
integer. XY edges are half-open; pure tangencies have no blocking volume.
Sight excludes a hit at the target endpoint, but includes blocking origin overlap.

PRNG v1 specifies SHA256 of the compact canonical JSON array
`[seedHex,stage,ruleId,zoneKey,attempt,streamName,counter]`, UTF-8, first four bytes
unsigned big-endian. Counter starts at zero and increments for every candidate,
including rejected words, across calls in the named stream. For width `hi-lo`,
reject words >= `2^32 - (2^32 % width)`, then return `lo + word % width`.
Vectors include non-JS-safe u64 seeds represented as 16 hex characters, signed
output intervals and actual rejection steps. They specify arithmetic, not a
shipping generator implementation.

No Rust loader/hash roundtrip, server authority, runtime portal state, route
solver, new-session UI, renderer, texel pick, GPU depth, observer authorization or
map generator is connected in this unit. Stair/lift/door portals describe endpoints
only; they are not proof of travel. The shaft wall demonstrates solid blocking,
not a complete lift enclosure. Geometry filtering is not visibility permission.
The full M0 gate still requires Rust integration and geometry-hash parity.

ID ties use stable ASCII order. `screenRay` requires an explicit origin height above
the authorized geometry bounds, including all solids; no fixed tower height is assumed.

Run from `arena/client`: `node --test tests/tower-geometry.test.mjs`.
