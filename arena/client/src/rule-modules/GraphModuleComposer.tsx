import { addGuardRepairFragment, guardRepairModule, isTacticalModule } from "../../../behavior-modules/graph";
import { GraphRoomSelect } from "../rule-graph/GraphRoomSelect";
import { TacticalModuleFields } from "../rule-graph/TacticalModuleFields";
import { CustomModuleFields } from "./custom/CustomModuleFields";
import { useEffect, useRef, useState } from "react";
import { addCustomModule, freshGraphId, type GraphPatch, type RuleGraph } from "../../../behavior-modules/graph";
import { BehaviorModuleCard } from "../BehaviorModuleCard";
import { CompositionModuleFields } from "../rule-graph/CompositionModuleFields";
import type { GraphSelection } from "../rule-graph/graphObjects";
import { roleNames } from "../types";
import { graphModuleName, moduleCatalog, type ModuleRequest } from "./moduleCatalog";
export function GraphModuleComposer({ graph, request, onChange, onApply, onSelect }: {
  graph: RuleGraph; request: ModuleRequest; onChange: (request: ModuleRequest | null) => void;
  onApply: (patch: GraphPatch) => void; onSelect: (selection: GraphSelection) => void;
}) {
  const guard = graph.roles.find(role => role.role === "guard");
  const [targetId, setTargetId] = useState("");
  const [expanded, setExpanded] = useState(true);
  const preview = useRef<HTMLElement>(null);
  const target = graph.states.find(state => state.id === targetId);
  const module = request.type !== "existing" ? request.module : graph.modules.find(module => module.moduleId === request.moduleId);
  useEffect(() => { setTargetId(request.type === "guardRepair" ? guard?.initialStateId ?? "" : ""); }, [request.type, guard?.initialStateId]);
  useEffect(() => { preview.current?.focus(); }, [request.type, module?.moduleId]);
  const cancel = () => { onChange(null); requestAnimationFrame(() => document.querySelector<HTMLButtonElement>(".module-catalog > button")?.focus()); };
  if (!module) return <p>请选择当前图中的模块实例。<button onClick={cancel}>返回编排</button></p>;
  const references = request.type !== "existing" ? [] : graph.nodes.filter(node => node.type === "module" && node.moduleId === module.moduleId);
  const instanceId = request.type !== "existing" ? freshGraphId(graph, module.moduleId) : module.moduleId;
  const missingBinding = request.type === "guardRepair" && (!guard || !request.module.config.target.roomId);
  const confirm = () => {
    if (!target || missingBinding) return;
    const finish = (nodeId: string) => {
      onSelect({ kind: "states", id: target.id });
      onSelect({ kind: "nodes", id: nodeId });
      if (request.type !== "guardRepair") onSelect({ kind: "modules", id: instanceId });
      onChange(null);
      requestAnimationFrame(() => document.querySelector<HTMLInputElement>(".graph-inspector input")?.focus());
    };
    if (request.type === "guardRepair") {
      const { patch, readyId } = addGuardRepairFragment(graph, target, request.module);
      onApply(patch);
      return finish(readyId);
    }
    const next = { ...module, moduleId: instanceId };
    const withModule = { ...graph, modules: request.type !== "existing" ? [...graph.modules, next] : graph.modules };
    const nodeId = freshGraphId(withModule, `${instanceId}-node`);
    onApply({ graphId: graph.graphId, baseRevision: graph.revision, operations: [
      ...(request.type === "custom" ? addCustomModule(graph, request.definition, instanceId).operations.map(operation => operation.type === "putModule" ? { ...operation, module: next } : operation) : request.type === "new" ? [{ type: "putModule" as const, module: next }] : []),
      { type: "putNode", node: { id: nodeId, type: "module", moduleId: instanceId, fallback: target.treeId } },
      { type: "putState", state: { ...target, treeId: nodeId } },
    ] });
    finish(nodeId);
  };
  return <section ref={preview} tabIndex={-1} className="module-composer" aria-label="模块接入预览">
    <h3>{request.type === "guardRepair" ? "添加片段 · 清场后维修" : `${request.type !== "existing" ? "添加独立实例" : "引用共享实例"} · ${graphModuleName(graph, module)}`}</h3>
    {request.type === "guardRepair" ? <>
      <p>守卷人已到指定房间、房内敌人已清除且建材至少有 2 份时，维修受损最重的己方设施。只剩 1 份或没有可修设施时，继续原规则。</p>
      <GraphRoomSelect label="维修房间" value={request.module.config.target.roomId} onChange={roomId => onChange({ type: "guardRepair", module: guardRepairModule(roomId) })} />
      {!guard && <p role="alert">请先添加守卷人岗位入口。</p>}
    </> : <p>{module.kind === "custom" ? "使用图中锁定的模块本体版本。" : moduleCatalog[module.kind].description}</p>}
    <p>实例 {instanceId} · 当前 {references.length} 个引用。{request.type === "existing" ? "参数沿用当前实例；接入后修改参数会影响所有引用。" : "参数确认后与接入一并保存。"}</p>
    {request.type !== "existing" && request.type !== "guardRepair" && (module.kind === "custom" ? <CustomModuleFields graph={request.type === "custom" ? { ...graph, customDefinitions: [...(graph.customDefinitions ?? []), request.definition] } : graph} module={module} onChange={module => onChange(request.type === "custom" ? { ...request, module } : { type: "new", module })} /> : isTacticalModule(module) ? <TacticalModuleFields module={module} onChange={module => onChange({ type: "new", module })} /> : module.kind === "scout" || module.kind === "patrol" || module.kind === "escort" ? <CompositionModuleFields module={module} onChange={module => onChange({ type: "new", module })} /> : <BehaviorModuleCard module={module} expanded={expanded} onToggle={() => setExpanded(!expanded)} onChange={module => onChange({ type: "new", module })} />)}
    <label>接入状态<select aria-label="模块接入状态" value={target?.id ?? ""} onChange={event => setTargetId(event.target.value)}><option value="">选择状态入口</option>{graph.states.map(state => <option key={state.id} value={state.id}>{state.name} · {graph.roles.filter(role => role.initialStateId === state.id).map(role => roleNames[role.role]).join(" / ")} · {state.id}</option>)}</select></label>
    {target && <p>直接入口岗位：{graph.roles.filter(role => role.initialStateId === target.id || role.fallbackStateId === target.id).map(role => roleNames[role.role]).join(" / ") || "由状态转移进入"}；条件不足 → {target.treeId}（原持续树）。</p>}
    <div className="module-actions"><button disabled={!target || missingBinding} onClick={confirm}>确认接入模块</button><button onClick={cancel}>返回编排</button></div>
  </section>;
}
