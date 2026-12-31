import { useState } from "react";
import { coordinates, techNames, type Economy, type Tech } from "./api";

const effect: Record<Tech, string> = {
  logistics: "每级全队每人携带容量 +5。",
  construction: "每级修塔多恢复 10 耐久，仍消耗 2 材料。",
  catalog: "每级每处正常产出的研读书架、核心书库每 10 刻多得 2 分。",
  combat: "每级角色命中伤害 +2，防御塔伤害不变。",
  chant: "前线补给后仍有伤势时，额外消耗 1 算力，每级多恢复 5 生命。",
};
const blocked: Record<string, string> = {
  notAtShelf: "未到达研读地点",
  notControlled: "尚未控制研读地点",
  contested: "敌方在场",
  maxLevel: "已满级",
  cargo: "携带材料不足",
  supplies: "补给不足",
  compute: "算力不足",
  memeFlow: "模因流量不足",
};
const resources = {
  cargo: "携带材料",
  supplies: "补给",
  compute: "算力",
  memeFlow: "模因流量",
};
const keys = Object.keys(resources) as (keyof typeof resources)[];
export function Research({
  economy,
  active,
  cargo,
  script,
  disabled,
  order,
}: {
  economy: Economy;
  active?: Tech | null;
  cargo: number;
  script: boolean;
  disabled: boolean;
  order: (study: Tech | null) => void;
}) {
  const [tech, setTech] = useState<Tech>(active ?? "logistics");
  const { tech: levels, costs, lastStudy: last } = economy;
  const cost = costs[tech];
  const running = !script && active && costs[active] != null;
  return (
    <>
      <select
        aria-label="科技分支"
        value={tech}
        disabled={disabled}
        onChange={(e) => setTech(e.target.value as Tech)}
      >
        {(Object.keys(techNames) as Tech[]).map((key) => (
          <option key={key} value={key}>
            {techNames[key]} · {levels[key]} / 3 级
          </option>
        ))}
      </select>
      <p>{effect[tech]}</p>
      <strong>
        {cost ? `升至 ${levels[tech] + 1} 级 · 持有 / 投入` : "已满级 · 持有"}
      </strong>
      <div className="sc-costs">
        {keys.map((key) => {
          const held = key === "cargo" ? cargo : economy[key];
          return (
            <span key={key}>
              {resources[key]}{" "}
              <b className={cost && held < cost[key] ? "shortage" : ""}>
                {held}
                {cost && ` / ${cost[key]}`}
              </b>
            </span>
          );
        })}
      </div>
      <p>
        侦察员携带材料前往我方书架，无敌人在场且资源足够时逐级投入。可先在地图指定据点两格内的研读书架。
      </p>
      {script && <p>开始研读将停用脚本。</p>}
      {running && <small>正在研读 · {techNames[active]}</small>}
      <div className="sc-row">
        {running && (
          <button disabled={disabled} onClick={() => order(null)}>
            停止研读
          </button>
        )}
        <button
          className="sc-gold"
          disabled={disabled || !cost || (!!running && active === tech)}
          onClick={() => order(tech)}
        >
          {running && active !== tech ? "切换至" : "研读"}
          {techNames[tech]}
        </button>
      </div>
      {last && (
        <p>
          第 {last.tick} 刻 · {coordinates(last.roomId)} ·{" "}
          {techNames[last.tech]} {last.level} 级<br />
          {last.blockedReason
            ? `未扣费：${blocked[last.blockedReason] ?? last.blockedReason}`
            : `已投入：${keys.map((key) => resources[key] + last.spent[key]).join("、")}`}
        </p>
      )}
    </>
  );
}
