# Layout inspector

Generate an authoring proposal using the tower pack's `generate-layout.mjs`, then run:

```sh
node arena/tools/tower-layout-inspector/inspect.mjs proposal.json layout.html
```

Open the standalone HTML locally. Floor buttons work with keyboard and pointer. The view shows room bounds, two-cell corridor paths, reserved volumes and selected slab openings; listed intersections need review. This is an authoring proposal, not a baked or fairness-validated map. Do not use private match data.
