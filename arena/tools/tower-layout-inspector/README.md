# Layout inspector

Generate an authoring proposal using the tower pack's `generate-layout.mjs`, then run:

```sh
node arena/tools/tower-layout-inspector/inspect.mjs proposal.json layout.html
```

Open the standalone HTML locally. Floor buttons work with keyboard and pointer. The view shows room bounds, two-cell corridor paths, reserved volumes and selected slab openings; listed intersections need review. This is an authoring proposal, not a baked or fairness-validated map. Do not use private match data.

To compare two generated proposals on each floor, run:

```sh
node arena/tools/tower-layout-inspector/compare.mjs A.json B.json comparison.html
```

Room-slot socket identities ignore candidate width. The two panels show each proposal's actual path; dashed lines show the other path where the endpoints match but geometry differs.
