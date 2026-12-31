import { useEffect, useState } from "react";
import {
  endpoint,
  request,
  type Project,
  type Rollback,
  type Seat,
  type State,
} from "./api";
import { example } from "./example";

const template: Project = { entry: "main.ts", files: { "main.ts": example } };
const selectStyle = {
  minHeight: 44,
  width: "100%",
  maxWidth: "100%",
  fontSize: 16,
};
type Version = {
  sourceHash: string;
  parentSourceHash?: string;
  entry: string;
  createdAtTick: number;
};
type History = { activeSourceHash: string | null; versions: Version[] };

function changes(before: Project, after: Project) {
  const old = Object.keys(before.files),
    next = Object.keys(after.files);
  const added = next.filter((f) => !Object.hasOwn(before.files, f)).length;
  const removed = old.filter((f) => !Object.hasOwn(after.files, f)).length;
  const edited = old.filter(
    (f) => Object.hasOwn(after.files, f) && before.files[f] !== after.files[f],
  ).length;
  return `相对上一版：新增 ${added}、修改 ${edited}、删除 ${removed} 个文件`;
}

function Versions({
  seat,
  disabled,
  settled,
  take,
  rollback,
}: {
  seat: Seat;
  disabled: boolean;
  settled: boolean;
  take: (project: Project) => void;
  rollback: (hash: string, project: Project) => void;
}) {
  const [history, setHistory] = useState<History>();
  const [hash, setHash] = useState("");
  const [selected, setSelected] = useState<Project>();
  const [summary, setSummary] = useState("");
  const [error, setError] = useState("");
  const [confirming, setConfirming] = useState(false);
  const path = endpoint(seat.seasonId) + "/scripts/versions";
  useEffect(() => {
    let live = true;
    request<History>(path, seat)
      .then((data) => {
        if (!live) return;
        setHistory(data);
        setHash(data.versions[0]?.sourceHash ?? "");
      })
      .catch((e) => {
        if (live) setError(e.message);
      });
    return () => {
      live = false;
    };
  }, [path, seat]);

  useEffect(() => {
    if (!history || !hash) return;
    let live = true;
    const load = (id: string) =>
      request<{ project: Project }>(
        path + "/" + encodeURIComponent(id),
        seat,
      ).then((r) => r.project);
    const parent = history.versions.find(
      (v) => v.sourceHash === hash,
    )?.parentSourceHash;
    async function read() {
      const project = await load(hash);
      if (!live) return;
      setSelected(project);
      if (!parent) return;
      // The list is ordered by use, not by creation. A parent can also age out.
      if (!history?.versions.some((v) => v.sourceHash === parent)) {
        setSummary("上一版已不在最近版本中");
        return;
      }
      const before = await load(parent).catch(() => null);
      if (live)
        setSummary(before ? changes(before, project) : "上一版暂时无法比较");
    }
    read().catch((e) => {
      if (live) setError(e.message);
    });
    return () => {
      live = false;
    };
  }, [history, hash, path, seat]);
  if (!history) return <p>{error || "读取版本中…"}</p>;
  if (!history.versions.length) return <p>尚未发布过规则。</p>;
  return (
    <>
      <select
        className="room-select"
        style={selectStyle}
        aria-label="规则版本"
        disabled={disabled}
        value={hash}
        onChange={(e) => {
          setHash(e.target.value);
          setSelected(undefined);
          setSummary("");
          setError("");
          setConfirming(false);
        }}
      >
        {history.versions.map((v) => (
          <option key={v.sourceHash} value={v.sourceHash}>
            {history.activeSourceHash === v.sourceHash ? "当前 · " : ""}第{" "}
            {v.createdAtTick} 刻 · {v.sourceHash.slice(0, 12)}
          </option>
        ))}
      </select>
      {selected ? (
        <>
          <p>
            入口 {selected.entry} · {Object.keys(selected.files).length} 个文件
          </p>
          {summary && <small>{summary}</small>}
          {confirming ? (
            <p>
              下一拍切换到 {hash.slice(0, 12)}
              ，重置脚本内存。保留本地草稿和战况。
            </p>
          ) : (
            <p>取回只改本地草稿，不影响当前规则。</p>
          )}
          <div className="sc-row">
            <button
              disabled={disabled}
              onClick={() =>
                confirming ? setConfirming(false) : take(selected)
              }
            >
              {confirming ? "取消" : "取回为草稿"}
            </button>
            <button
              className="sc-gold"
              disabled={
                disabled || settled || hash === history.activeSourceHash
              }
              onClick={() =>
                confirming ? rollback(hash, selected) : setConfirming(true)
              }
            >
              {confirming ? "确认回滚" : "热回滚"}
            </button>
          </div>
        </>
      ) : (
        <p>{error || "读取版本源码中…"}</p>
      )}
    </>
  );
}

export function Editor({
  seat,
  script,
  disabled,
  settled,
  publish,
  clearReceipt,
}: {
  seat: Seat;
  script: State["script"];
  disabled: boolean;
  settled: boolean;
  publish: (data: Project | Rollback) => Promise<boolean>;
  clearReceipt: () => void;
}) {
  const [current, setCurrent] = useState<Project>();
  const [draft, setDraft] = useState<Project>();
  const [file, setFile] = useState("");
  const [history, setHistory] = useState(false);
  const [error, setError] = useState("");
  const key = `arena.season.draft:${seat.seasonId}:${seat.playerId}`;
  const projectKey = `${key}:project`;
  useEffect(() => {
    let live = true;
    request<Project | null>(endpoint(seat.seasonId) + "/scripts", seat)
      .then((data) => {
        if (!live) return;
        const base = data ?? template;
        setCurrent(base);
        setFile(base.entry);
        // The previous editor saved just the entry as plain text.
        const stored = localStorage.getItem(projectKey);
        const legacy = localStorage.getItem(key);
        const saved: Project | undefined = stored
          ? JSON.parse(stored)
          : legacy === null
            ? undefined
            : { ...base, files: { ...base.files, [base.entry]: legacy } };
        setDraft(saved);
        if (saved) setFile(saved.entry);
      })
      .catch((e) => {
        if (live) setError(e.message);
      });
    return () => {
      live = false;
    };
  }, [seat, key, projectKey]);
  const project = draft ?? current;
  if (!project) return <p>{error || "读取项目中…"}</p>;
  const { entry, files } = project;
  function save(next?: Project) {
    setDraft(next);
    try {
      if (next) localStorage.setItem(projectKey, JSON.stringify(next));
      else localStorage.removeItem(projectKey);
      localStorage.removeItem(key);
      setError("");
    } catch {
      setError("本地草稿保存失败，请在关闭前复制源码。");
    }
  }
  return (
    <>
      <div className="sc-row">
        <small>
          {script
            ? `已发布 · 第 ${script.publishedAtTick} 刻 · ${script.sourceHash.slice(0, 12)}`
            : "预制策略"}
        </small>
        <button
          disabled={disabled}
          onClick={() => {
            clearReceipt();
            setHistory(!history);
          }}
        >
          {history ? "返回编辑" : "版本历史"}
        </button>
      </div>
      {error && <p role="alert">{error}</p>}
      {history ? (
        <Versions
          key={script?.sourceHash}
          seat={seat}
          disabled={disabled}
          settled={settled}
          take={(next) => {
            if (
              draft &&
              !window.confirm("取回此版本将替换未发布的本地草稿，是否继续？")
            )
              return;
            save(next);
            setFile(next.entry);
            setHistory(false);
          }}
          rollback={async (sourceHash, next) => {
            if (await publish({ sourceHash })) {
              setCurrent(next);
              if (!draft) setFile(next.entry);
              setHistory(false);
            }
          }}
        />
      ) : (
        <>
          <div className="sc-row">
            <b>
              {entry} {draft && "· 草稿"}
            </b>
            <button
              disabled={disabled || !draft}
              onClick={() => {
                save();
                setFile(current!.entry);
                clearReceipt();
              }}
            >
              还原
            </button>
            <button
              disabled={disabled}
              onClick={() => {
                save(template);
                setFile(template.entry);
                clearReceipt();
              }}
            >
              采集示例
            </button>
          </div>
          {Object.keys(files).length > 1 && (
            <select
              className="room-select"
              style={selectStyle}
              aria-label="项目文件"
              value={file}
              disabled={disabled}
              onChange={(e) => setFile(e.target.value)}
            >
              {Object.keys(files).map((name) => (
                <option key={name} value={name}>
                  {name}
                  {entry === name ? " · 入口" : ""}
                </option>
              ))}
            </select>
          )}
          <textarea
            aria-label="TypeScript 源码"
            spellCheck={false}
            autoCorrect="off"
            autoCapitalize="off"
            readOnly={disabled}
            value={files[file] ?? ""}
            onChange={(e) => {
              save({ entry, files: { ...files, [file]: e.target.value } });
              clearReceipt();
            }}
          />
          <details>
            <summary>decide · 可用指令</summary>
            每人执行 priority 最大的一项，必填 actorId。move /
            claim（roomId）、gather、deliver、attack（targetId）、build（roomId，kind:
            "tower"）、repair（buildingId 为房间编号）。每刻移动一格。
          </details>
          <button
            className="sc-gold"
            disabled={disabled || settled || !files[entry]?.trim()}
            onClick={async () => {
              if (await publish(project)) {
                setCurrent(project);
                save();
              }
            }}
          >
            发布并启用
          </button>
        </>
      )}
    </>
  );
}
