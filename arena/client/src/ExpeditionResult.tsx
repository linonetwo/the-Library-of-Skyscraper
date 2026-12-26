import { scenarioText } from "./scenarioLabels";
import { useEffect, useState } from "react";
import { arenaApi } from "./arenaApi";
import type { RuleVersionSource } from "./scriptTypes";
import ExpeditionSummary from "./ExpeditionSummary";
import TacticalResult from "./TacticalResult";
import "./styles/tactical-result.css";
import { resultEvent } from "./eventReplay";
import { useArena } from "./ArenaWorkspace";
function PublishedSource({ session, hash }: {
  session: Parameters<typeof arenaApi.scriptVersion>[0];
  hash: string;
}) {
  const [open, setOpen] = useState(false);
  const [archive, setArchive] = useState<RuleVersionSource>();
  const [file, setFile] = useState("");
  const [error, setError] = useState(false);
  useEffect(() => {
    if (!open) return;
    let active = true;
    arenaApi.scriptVersion(session, hash).then(value => {
      if (!active) return;
      setArchive(value);
      setFile(value.version.entry);
    }).catch(() => { if (active) setError(true); });
    return () => { active = false; };
  }, [open, session, hash]);
  return <details className="result-source" onToggle={event => {
    if (event.currentTarget.open) setError(false);
    setOpen(event.currentTarget.open);
  }}>
    <summary>查看我的已发布源码</summary>
    {open && (error ? <p role="alert">无法读取该版本。请关闭后重试。</p> : archive ? <>
      <label>源码文件 <select value={file} onChange={event => setFile(event.target.value)}>
        {Object.keys(archive.project.files).sort().map(name => <option key={name}>{name}</option>)}
      </select></label>
      <pre tabIndex={0} aria-label="已发布源码"><code>{archive.project.files[file]}</code></pre>
    </> : <p role="status">正在读取已发布源码…</p>)}
  </details>;
}

export default function ExpeditionResult() {
  const { snapshot, session, command, setView, setJournalFocus, setLobby, view, lobby } =
    useArena();
  if (!snapshot?.result || view !== "map" || lobby) return null;
  const event = resultEvent(snapshot);
  const ownRules = session?.sessionId === snapshot.sessionId
    ? snapshot.players.find(player => player.id === session.playerId)?.script
    : undefined;
  return (
    <div className={`result-card${snapshot.scenarioId==='seal-contest'?' tactical-result':''}`}>
      {snapshot.scenarioId==='seal-contest'
        ? <TacticalResult snapshot={snapshot} playerId={session?.playerId}/>
        : <ExpeditionSummary snapshot={snapshot} playerId={session?.playerId}/>}
      {ownRules && <p>
        我的当前已发布规则 · <code title={ownRules.sourceHash}>{ownRules.sourceHash.slice(0, 12)}</code> · 发布于 T{ownRules.publishedAtTick}
      </p>}
      {session && ownRules && <PublishedSource
        key={JSON.stringify([session.sessionId, session.playerId, ownRules.sourceHash])}
        session={session} hash={ownRules.sourceHash}
      />}
      <button onClick={() => {
        setJournalFocus(event ? { sessionId: snapshot.sessionId, event } : null);
        setView("journal");
      }}>打开日志与回放</button>
      {event && <p>{event.kind === "settlement" ? "结算事件" : "最后记录事件"} · T{event.tick} · {scenarioText(event.message)}</p>}
      {snapshot.mode === "training" ? (
        <button
          className="primary"
          onClick={() => void command({ type: "reset" })}
        >
          相同 seed 重试
        </button>
      ) : (
        <button className="primary" onClick={() => setLobby(true)}>
          返回联机大厅
        </button>
      )}
    </div>
  );
}
