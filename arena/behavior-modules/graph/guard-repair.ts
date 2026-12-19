import { freshGraphId } from "./edit";
import { createTacticalModule, type TacticalModule } from "./tactical-types";
import type { GraphPatch, GraphState, RuleGraph } from "./types";

export function guardRepairModule(roomId = "room-3") {
  return {
    ...createTacticalModule("repair", "guard-repair"),
    roleFilter: ["guard"],
    config: { target: { type: "ownBuildingInRoom", roomId, select: "mostDamaged" } },
  } satisfies TacticalModule;
}

/** Both an unmet condition and a missing repair target resume the original tree. */
export function addGuardRepairFragment(graph: RuleGraph, state: GraphState, module: ReturnType<typeof guardRepairModule>) {
  const moduleId = freshGraphId(graph, module.moduleId);
  const rootId = freshGraphId(graph, `${moduleId}-ready`);
  const repairId = freshGraphId(graph, `${moduleId}-node`);
  const patch: GraphPatch = {
    graphId: graph.graphId, baseRevision: graph.revision,
    operations: [
      { type: "putModule", module: { ...module, moduleId } },
      { type: "putNode", node: {
        id: rootId, type: "condition", yes: repairId, no: state.treeId,
        condition: { type: "all", conditions: [
          { type: "atRoom", roomId: module.config.target.roomId, missing: false },
          { type: "compare", field: "roomEnemyHp", op: "eq", value: 0, missing: false },
          { type: "compare", field: "materials", op: "gt", value: 1, missing: false },
        ] },
      } },
      { type: "putNode", node: { id: repairId, type: "module", moduleId, fallback: state.treeId } },
      { type: "putState", state: { ...state, treeId: rootId } },
    ],
  };
  return { patch, rootId, moduleId };
}
