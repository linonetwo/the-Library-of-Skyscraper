import { useEffect, useState } from "react";
import { endpoint, request, type Project, type Seat, type State } from "./api";
import { example } from "./example";

export function Editor({
  seat,
  script,
  disabled,
  publish,
}: {
  seat: Seat;
  script: State["script"];
  disabled: boolean;
  publish: (data: Project) => Promise<boolean>;
}) {
  const [project, setProject] = useState<Project>();
  const [source, setSource] = useState("");
  const [error, setError] = useState("");
  const key = `arena.season.draft:${seat.seasonId}:${seat.playerId}`;
  useEffect(() => {
    let active = true;
    request<Project | null>(endpoint(seat.seasonId) + "/scripts", seat)
      .then((data) => {
        if (!active) return;
        const current = data ?? {
          entry: "main.ts",
          files: { "main.ts": example },
        };
        setSource(localStorage.getItem(key) ?? current.files[current.entry]);
        setProject(current);
      })
      .catch((e) => {
        if (active) setError(e.message);
      });
    return () => {
      active = false;
    };
  }, [seat, key]);
  if (!project) return <p>{error || "读取项目中…"}</p>;
  const { entry, files } = project;
  function edit(value: string) {
    setSource(value);
    localStorage.setItem(key, value);
  }
  return (
    <>
      <div className="sc-row">
        <b>
          {entry} {source !== files[entry] && "· 草稿"}
        </b>
        <button disabled={disabled} onClick={() => edit(files[entry])}>
          还原
        </button>
        <button disabled={disabled} onClick={() => edit(example)}>
          采集示例
        </button>
      </div>
      {script && (
        <small title={script.sourceHash}>
          已发布 · 第 {script.publishedAtTick} 刻 ·{" "}
          {script.sourceHash.slice(0, 12)}
        </small>
      )}
      <textarea
        aria-label="TypeScript 源码"
        spellCheck={false}
        autoCorrect="off"
        autoCapitalize="off"
        readOnly={disabled}
        value={source}
        onChange={(e) => edit(e.target.value)}
      />
      <details>
        <summary>decide · 可用指令</summary>
        每人执行 priority 最大的一项，必填 actorId。move /
        claim（roomId）、gather、deliver、attack（targetId）、build（roomId，kind:
        "tower"）、repair（buildingId 为房间编号）。每刻移动一格。
      </details>
      <button
        className="sc-gold"
        disabled={disabled || !source.trim()}
        onClick={async () => {
          const next = { entry, files: { ...files, [entry]: source } };
          if (await publish(next)) {
            setProject(next);
            localStorage.removeItem(key);
          }
        }}
      >
        发布并启用
      </button>
    </>
  );
}
