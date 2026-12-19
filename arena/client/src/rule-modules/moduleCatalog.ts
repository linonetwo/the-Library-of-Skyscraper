import { createDefaultBehaviorPlan } from "../../../behavior-modules";
import { createCompositionGraph, createTacticalModule, TACTICAL_MODULE_KINDS, type guardRepairModule, type GraphModule, type CustomModuleDefinition, type CustomModuleBinding } from "../../../behavior-modules/graph";
export type ModuleKind = Exclude<GraphModule["kind"], "custom">;
export const moduleKinds: ModuleKind[] = [...TACTICAL_MODULE_KINDS, "scout", "patrol", "escort", "gather", "haul", "build", "defend", "retreat"];
export type ModuleRequest = { type: "new"; module: GraphModule } | { type: "existing"; moduleId: string } | { type: "custom"; definition: CustomModuleDefinition; module: CustomModuleBinding }
  | { type: "guardRepair"; module: ReturnType<typeof guardRepairModule> };
export const moduleCatalog: Record<ModuleKind, { name: string; description: string }> = {
  attack: { name: "定点攻击", description: "对指定敌人执行一次接敌或攻击；目标不可用时回退。" },
  repair: { name: "维修建筑", description: "接近或维修受损己方建筑。另可选「清场后维修」片段，守卷人保留最后一份建材。" },
  claim: { name: "争夺据点", description: "前往控制点并争夺；目标不可用时回退。" },
  cast: { name: "施放墨印", description: "对指定敌人施放墨印；能量或冷却条件不足时回退。" },
  gather: { name: "采集藏材", description: "采集岗位前往资源房；资源不可用时回退。" },
  haul: { name: "运输入库", description: "携带达到门槛时返回入库；货量不足时回退。" },
  build: { name: "建造设施", description: "材料充足且房间安全时建造指定设施；条件不足时回退。" },
  defend: { name: "据点防守", description: "前往指定房间清守；无可用行动时回退。" },
  retreat: { name: "低血撤退", description: "生命值低于门槛时返回基地；健康时回退。" },
  scout: { name: "侦察", description: "前往指定房间并定期报告；房内风险超限时回退。" },
  patrol: { name: "巡逻", description: "按顺序巡访并驻留；路线不可用时回退。" },
  escort: { name: "护送", description: "跟随本队有货队友；目标缺失或货量不足时回退。" },
};
/** Defaults come from the official domain examples, including the original five. */
export function moduleTemplate(kind: ModuleKind): GraphModule {
  if (kind === "attack" || kind === "repair" || kind === "claim" || kind === "cast") return createTacticalModule(kind, kind);
  const templates: GraphModule[] = [...createDefaultBehaviorPlan().modules, ...createCompositionGraph().modules];
  return structuredClone(templates.find(module => module.kind === kind)!);
}

export function graphModuleName(graph: import("../../../behavior-modules/graph").RuleGraph, module: GraphModule): string {
  return module.kind === "custom" ? graph.customDefinitions?.find(item => item.definitionId === module.definitionId && item.revisionId === module.revisionId)?.name ?? "自定义模块" : moduleCatalog[module.kind].name;
}
