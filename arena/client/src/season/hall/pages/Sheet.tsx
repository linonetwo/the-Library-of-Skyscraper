import { useEffect, useRef, useState } from "react";
import { BookOpen, Check, Copy, X } from "lucide-react";
import { actorName } from "../../api";
import { example } from "./example";
import { Receipts } from "./Receipts";
import type { ShelfInfo } from "./shelf";

type Props = { info: ShelfInfo; following?: string; close: () => void };

function Sample({ info, actor }: { info: ShelfInfo; actor: string }) {
  const [{ step, code }] = useState(() => example(info, actor));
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
          info={info}
          actor={reader.id}
        />
      </article>
    </dialog>
  );
}
