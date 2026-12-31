import { useEffect, useRef, useState } from "react";
import { BookOpen, Check, Copy, X } from "lucide-react";
import { actorName } from "../../api";
import { example } from "./example";
import { blinkCode } from "./blink";
import { Receipts } from "./Receipts";
import type { ShelfInfo } from "./shelf";

type Props = { info: ShelfInfo; following?: string; close: () => void };

function Sample({ make }: { make: () => { step: string; code: string } }) {
  const [{ step, code }] = useState(make);
  const [status, setStatus] = useState("");
  const details = useRef<HTMLDetailsElement>(null);
  const text = useRef<HTMLTextAreaElement>(null);
  async function copy() {
    try {
      await navigator.clipboard.writeText(code);
      setStatus("已复制，请在「规则」中试跑");
    } catch {
      if (!details.current || !text.current) return;
      details.current.open = true;
      text.current.select();
      setStatus("请手动复制选中的代码");
    }
  }
  return (
    <section className="sh-sample">
      <button onClick={copy}>
        {status.startsWith("已") ? <Check /> : <Copy />}
        复制{step} TS
      </button>
      <details ref={details}>
        <summary>查看 main.ts</summary>
        <textarea
          ref={text}
          readOnly
          value={code}
          aria-label={`${step} TypeScript 示例`}
        />
      </details>
      <small role="status">
        {status || "仅复制本步示例。若要发布，请先备份现有规则。"}
      </small>
    </section>
  );
}

function Blink({ skill }: { skill: NonNullable<ShelfInfo["blink"]> }) {
  const { receipt, cooldown, readyTick } = skill;
  return (
    <details className="sh-blink">
      <summary>
        本队已学会步法 · {receipt ? receipt.result : "查看示例"}
      </summary>
      <div>
        <p>
          第 {skill.learned} 拍在此习得。守卫可移至同高、3 米内的可达脚点。
          起咏耗 1 能量，2 拍后落地，冷却 8 拍。
        </p>
        <small>
          共享能量 {skill.energy} · {skill.status} ·{" "}
          {cooldown ? `冷却余 ${cooldown} 拍（第 ${readyTick} 拍结束）` : "步法冷却已好"}
        </small>
        {receipt && (
          <section className="sh-receipts" aria-label="本队步法回执">
            <strong>
              {receipt.start} → {receipt.tick} 拍 · {receipt.result} · 耗能 1
            </strong>
            {receipt.reason && <p role="status">{receipt.reason}</p>}
            <small>厅内起点 {receipt.origin} 米</small>
            <small>{receipt.impact ? `实际落点 ${receipt.impact} 米` : "未落地"}</small>
          </section>
        )}
        <small>
          复制到「规则」的 main.ts，先试跑再发布。仅守卫行动，条件满足时尝试一次；
          受阻或被打断也不重试。
        </small>
        <Sample make={() => ({ step: "步法", code: blinkCode })} />
      </div>
    </details>
  );
}

export function Sheet({ info, following, close }: Props) {
  const dialog = useRef<HTMLDialogElement>(null);
  const [chosen, setChosen] = useState(following);
  const { readers, recipe, page, cost, tick } = info;
  const reader = readers.find((r) => r.id === chosen) ?? readers[0];
  const needed = recipe?.cargo ?? (page ? cost : 0);
  useEffect(() => {
    const node = dialog.current!;
    node.showModal();
    return () => node.close();
  }, []);
  return (
    <dialog
      className="sh-sheet"
      ref={dialog}
      aria-label="西侧书架"
      onCancel={(e) => {
        e.preventDefault();
        e.stopPropagation();
        close();
      }}
      onClick={(e) => {
        if (e.target === dialog.current) close();
      }}
    >
      <article>
        <div className="sh-sheet-title">
          <BookOpen />
          <strong>西侧书架</strong>
          <small>二层 · {recipe ? "已鉴定" : page ? "待鉴定" : "待查阅"}</small>
          <button onClick={close} aria-label="收起书架">
            <X />
          </button>
        </div>
        {info.blink && <Blink skill={info.blink} />}
        {page && (
          <div className="sh-original">
            <code>{page.key}</code>
            <small>
              第 {page.expiresAtTick} 刻换页 · 余 {page.expiresAtTick - tick} 刻
            </small>
          </div>
        )}
        {recipe ? (
          <div className="sh-recipe">
            <strong>当前条件</strong>
            <p>
              {recipe.cargo} 随身材料 ＋ {recipe.compute} 算力 →{" "}
              {recipe.supplies} 补给
            </p>
            <small>调用占一次行动。产出随时间变化，不计交付分。</small>
          </div>
        ) : (
          <p>
            {page ? "已查到原文。" : "队员沿西梯抵达平台后，先查阅本期原文。"}
            鉴定需付出 <strong>{cost} 份随身材料</strong>，之后才知道调用条件。
          </p>
        )}
        <Receipts info={info} />
        <label>
          示例执行者
          <select value={reader.id} onChange={(e) => setChosen(e.target.value)}>
            {readers.map((r) => (
              <option key={r.id} value={r.id}>
                {actorName(r)} · 随身材料 {r.cargo}
              </option>
            ))}
          </select>
        </label>
        {reader.cargo < needed && (
          <small>
            还缺 {needed - reader.cargo} 份随身材料。请先采集再回来。
          </small>
        )}
        <Sample
          key={JSON.stringify([
            reader.id,
            page?.key,
            page?.expiresAtTick,
            !!recipe,
          ])}
          make={() => example(info, reader.id)}
        />
      </article>
    </dialog>
  );
}
