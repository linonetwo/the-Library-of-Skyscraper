import type { ScriptHealth } from "./score";
import "./scriptHistory.css";

export function ScriptHistory({ health }: { health?: ScriptHealth }) {
  if (!health?.decisions) return null;
  const { firstTick, decisions, failures, incidents } = health;
  const start = firstTick == null ? "" : `第 ${firstTick} 拍起 · `;
  if (!failures)
    return (
      <small>
        {start}脚本执行 {decisions} 次，全部成功
      </small>
    );

  return (
    <details className="sr-history">
      <summary>
        脚本执行 {decisions} 次 · <b>失败 {failures} 次</b>
      </summary>
      <small>
        {start}最近 {incidents.length} 组错误，按回放结果拍排列。
        查「决策轨迹」时选前一拍。
      </small>
      {incidents.map((item) => (
        <article className="sr-decision" key={item.firstTick}>
          <div className="sr-heading">
            <b>
              第 {item.firstTick}
              {item.lastTick !== item.firstTick && `–${item.lastTick}`} 拍 ·
              失败 {item.failures} 次
            </b>
            <small>
              {item.recoveredAtTick == null
                ? "无恢复记录"
                : `第 ${item.recoveredAtTick} 拍恢复`}
            </small>
          </div>
          <p dir="auto">{item.message}</p>
          <details>
            <summary>
              版本 {item.sourceHash.slice(0, 12)} · 第 {item.publishedAtTick}{" "}
              拍发布
            </summary>
            <code>{item.sourceHash}</code>
          </details>
        </article>
      ))}
    </details>
  );
}
