import { nodeChildren } from "./diagnostics";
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
  const readyId = freshGraphId(graph, `${moduleId}-ready`);
  const repairId = freshGraphId(graph, `${moduleId}-node`);
  // Converted card plans share the entry chain across roles. Keep the original
  // retreat binding (including future threshold edits), but only splice this state.
  const entry = graph.nodes.find(node => node.id === state.treeId);
  const retreat = entry?.type === "module" && graph.modules.some(m => m.moduleId === entry.moduleId && m.kind === "retreat")
    ? entry : undefined;
  const shared = retreat && (graph.states.some(s => s.id !== state.id && s.treeId === retreat.id)
    || graph.nodes.some(node => nodeChildren(node).includes(retreat.id)));
  const rootId = shared ? freshGraphId(graph, `${moduleId}-retreat`) : retreat?.id ?? readyId;
  const resumeId = retreat?.fallback ?? state.treeId;
  const patch: GraphPatch = {
    graphId: graph.graphId, baseRevision: graph.revision,
    operations: [
      { type: "putModule", module: { ...module, moduleId } },
      ...(retreat ? [{ type: "putNode" as const, node: { ...retreat, id: rootId, fallback: readyId } }] : []),
      { type: "putNode", node: {
        id: readyId, type: "condition", yes: repairId, no: resumeId,
        condition: { type: "all", conditions: [
          { type: "atRoom", roomId: module.config.target.roomId, missing: false },
          { type: "compare", field: "roomEnemyHp", op: "eq", value: 0, missing: false },
          { type: "compare", field: "materials", op: "gt", value: 1, missing: false },
        ] },
      } },
      { type: "putNode", node: { id: repairId, type: "module", moduleId, fallback: resumeId } },
      { type: "putState", state: { ...state, treeId: rootId } },
    ],
  };
  return { patch, rootId, readyId, moduleId };
}
