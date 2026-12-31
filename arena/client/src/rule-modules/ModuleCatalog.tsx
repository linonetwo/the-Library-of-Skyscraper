import { useEffect, useMemo, useRef, useState } from "react";
import { roleNames } from "../types";
import { guardRepairModule, type CustomModuleDefinition, type RuleGraph } from "../../../behavior-modules/graph";
import { graphModuleName, moduleCatalog, moduleKinds, moduleTemplate, type ModuleRequest } from "./moduleCatalog";
import "./modules.css";
export function ModuleCatalog({ graph, onChoose, customDefinitions = [], onChooseCustom }: { graph: RuleGraph | null; onChoose: (request: ModuleRequest) => void; customDefinitions?: CustomModuleDefinition[]; onChooseCustom?: (definition: CustomModuleDefinition) => void }) {
  const [open, setOpen] = useState(false);
  const [query, setQuery] = useState("");
  const launch = useRef<HTMLButtonElement>(null);
  useEffect(() => {
    if (open && window.matchMedia("(max-width: 600px)").matches) {
      launch.current?.scrollIntoView({ block: "start" });
    }
  }, [open]);
  const term = query.trim().toLowerCase();
  const matches = (...fields: string[]) => fields.some(field => field.toLowerCase().includes(term));
  const templates = useMemo(() => open ? moduleKinds.map(kind => {
    const { name, description } = moduleCatalog[kind];
    const roles = (moduleTemplate(kind).roleFilter ?? ["gatherer", "guard", "scout"]).map(role => roleNames[role]).join(" / ");
    return { kind, name, description, roles };
  }) : [], [open]);
  const official = templates.filter(item => matches(item.kind, item.name, item.description, item.roles));
  const personal = customDefinitions.filter(item => matches(item.name, ...item.fields.map(field => field.label)));
  return <section className="module-catalog" aria-label="模块目录">
    <button ref={launch} aria-expanded={open} onClick={() => { setQuery(""); setOpen(!open); }}>
      {open ? "收起模块目录" : "＋添加模块"}
    </button>
    {open && <div>
      <p>选择模块预览参数和回退；确认接入后写入当前草稿。执行岗位可在参数中选择。</p>
      <div className="module-search">
        <input type="search" aria-label="搜索模块" placeholder="搜索名称、岗位或参数" value={query} onChange={event => setQuery(event.target.value)} />
        {query && <button onClick={() => setQuery("")}>清空</button>}
      </div>
      <p role="status">{official.length + personal.length ? `官方 ${official.length} · 我的 ${personal.length}` : "无匹配模块，试试其他关键词。"}</p>
      <div className="module-catalog-items">{official.map(({ kind, name, description, roles }) => <article key={kind}>
        <h4>{name}</h4><small>默认岗位：{roles}</small><p>{description}</p>
        <button aria-label={`选择模块 ${name}`} onClick={() => { onChoose({ type: "new", module: moduleTemplate(kind) }); setOpen(false); }}>预览添加</button>
        {kind === "repair" && <button onClick={() => { onChoose({ type: "guardRepair", module: guardRepairModule() }); setOpen(false); }}>预览清场后维修</button>}
      </article>)}</div>
      {personal.length > 0 && <section aria-label="目录中的我的模块"><h4>我的模块</h4>{personal.map(definition => <article key={`${definition.definitionId}:${definition.revisionId}`}><h4>{definition.name}</h4><p>版本 {definition.revisionId.slice(0, 12)}</p><button aria-label={`选择自定义模块 ${definition.name} ${definition.revisionId.slice(0, 12)}`} onClick={() => { onChooseCustom?.(definition); setOpen(false); }}>预览添加实例</button></article>)}</section>}
      {graph && <label>引用已有实例<select aria-label="引用已有模块实例" value="" onChange={event => { if (event.target.value) { onChoose({ type: "existing", moduleId: event.target.value }); setOpen(false); } }}>
        <option value="">选择共享实例</option>{graph.modules.map(module => <option key={module.moduleId} value={module.moduleId}>{graphModuleName(graph, module)} · {module.moduleId} · {graph.nodes.filter(node => node.type === "module" && node.moduleId === module.moduleId).length} 个引用</option>)}
      </select></label>}
      <button onClick={() => { setOpen(false); launch.current?.focus(); }}>返回编排</button>
    </div>}
  </section>;
}
