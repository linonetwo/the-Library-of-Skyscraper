import { actorName } from "../../api";
import type { ShelfInfo } from "./shelf";

const labels = {
  scanShelf: "查阅",
  identifyShelf: "鉴定",
  invokePage: "调用",
};
const blocked: Record<string, string> = {
  notAtShelf: "尚未到达书架",
  scanRequired: "请先查阅本期原文",
  identifyRequired: "需要先鉴定",
  pageChanged: "原文已更新，请重新查阅",
  cargo: "随身材料不足",
  compute: "算力不足",
  suppliesFull: "补给仓容不足",
};

export function Receipts({ info }: { info: ShelfInfo }) {
  const { receipts, readers } = info;
  if (!receipts.length)
    return <p className="sh-no-receipt">本书架暂无本队回执</p>;
  return (
    <section className="sh-receipts" aria-label="本队最近回执">
      {receipts.map((r, i) => {
        const reader = readers.find((a) => a.id === r.actorId);
        return (
          <div key={`${r.tick}:${r.actorId}:${i}`}>
            <strong>
              第 {r.tick} 刻 · {labels[r.action]}回执
            </strong>
            <small>
              {" "}
              {reader && actorName(reader)} {r.actorId}
            </small>
            {r.blockedReason && (
              <p role="status">
                受阻 · {blocked[r.blockedReason] ?? r.blockedReason}
              </p>
            )}
            <p>
              实耗 {r.spent.cargo} 材料、{r.spent.compute} 算力
              <b>实得 {r.supplies} 补给</b>
            </p>
            {r.submittedKey != null && r.submittedKey !== r.key && (
              <small>
                提交原文：<code>{JSON.stringify(r.submittedKey)}</code>
              </small>
            )}
            {r.recipe &&
              (r.expiresAtTick !== info.page?.expiresAtTick ||
                r.recipe.supplies !== info.recipe?.supplies) && (
                <small>
                  当拍条件：{r.recipe.cargo} 材料 ＋ {r.recipe.compute} 算力 →{" "}
                  {r.recipe.supplies} 补给
                </small>
              )}
          </div>
        );
      })}
    </section>
  );
}
