# Private tower trial v1

Enable the isolated resource with `ARENA_TOWER_TRIAL=1`. It is off by default and does not depend on `ARENA_TOWER_STUDY`. The seven-room API, public study identity and replay formats are unchanged.

- `POST /api/training/tower-m1a/sessions` (no body): 201 `{sessionId,actorId,token,snapshot}`.
- `GET /api/training/tower-m1a/sessions/{id}/state`: owner snapshot.
- `POST /api/training/tower-m1a/sessions/{id}/operations`: owner snapshot after acceptance or idempotent retry.
- Send `Authorization: Bearer <token>` on both owner operations. Do not put the token in a URL. Missing and unauthorized resources have the same 401 response; trial responses are `Cache-Control: no-store`.

Operation examples:

```json
{"type":"moveTo","clientCommandId":"1","actorId":"walker","slotId":"bridge-center"}
{"type":"interact","clientCommandId":"2","actorId":"walker","slotId":"bridge-center"}
{"type":"setLampEnabled","clientCommandId":"3","propId":"trial/lantern-01","enabled":false}
```

Use a unique `clientCommandId` per action (1–96 bytes). Retry an identical request with the same ID to get the current snapshot without applying it again. Reusing an ID with different fields, moving while in transit, taking or filing the bookmark while off slot, and operating on an unknown actor, slot or lamp all return 409 without consuming an operation. The trial accepts up to 4096 distinct actions. Lamp changes do not alter geometry or pathfinding. All three floors are available in the default training blueprint.

`mapInstanceId` incorporates a per-session UUID and the canonical static `geometryHash`. The hash covers the held map v1, connector paths, slots, lamp registration and blocker IDs; enabled state is per session. The lamp socket is local to its base (`orientation=0`, offset {x:0,y:0,z:1200} mm). Slab run boxes, marked solids, and stair bodies block light. Each open connector carries an ordered `path` of `{id,from,to,supportId,floorId?,widthMm?,thicknessMm?}`. `from` and `to` on a segment are points in world millimetres. The stairs' running line is 500 mm inside the lower-x edge of each 2000 mm wide flight; thickness extends down from the slope or landing. Both ends of each connector are `{endpointId,roomId,surfaceId,floorId,point}`; the closed lift has no path.

Move to `bridge-center`, wait for the actor to stand, interact to fetch, move to `objective`, wait and interact to file. Reverse through `bridge-center` to see both bridge mouths and stairs in the return direction. Movement stays on cells of the same surface until an explicit connector changes support. The server drives footpoint, task state and path cursor. `tick` counts elapsed movement clock steps (500 ms each); it does not accrue while idle. `pose.segment` runs in the actual travel direction, including on the reverse trip. Only interpolate within that segment for the sample's `elapsedTicks` and `totalTicks`; hold the last confirmed point if a crossing sample is missing. The server commits the accepted action and each active tick before publishing its state. A restart validates the exact held geometry and restores the in-flight segment and task without applying downtime as movement.
