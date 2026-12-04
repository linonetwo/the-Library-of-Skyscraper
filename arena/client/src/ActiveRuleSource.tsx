import { useEffect, useState } from "react";
import { useArena, presetNames } from "./ArenaWorkspace";
import { arenaApi } from "./arenaApi";
import type { RuleVersionSource } from "./scriptTypes";
import { roleNames } from "./types";
import "./styles/active-rule-source.css";

export function ActiveRuleSource({ busy, onEdit }: {
  busy: boolean;
  onEdit: (source: RuleVersionSource, file: string) => void;
}) {
  const { session, player, actor } = useArena();
  const hash = player?.script?.sourceHash;
  const [result, setResult] = useState<RuleVersionSource | null>(null);
  const [error, setError] = useState("");
  const [file, setFile] = useState("");
  const [retry, setRetry] = useState(0);
  const [confirm, setConfirm] = useState(false);
  useEffect(() => {
    setResult(null); setError(""); setConfirm(false);
    if (!session || !hash) return;
    let current = true;
    arenaApi.scriptVersion(session, hash).then(source => {
      if (current) { setResult(source); setFile(source.version.entry); }
    }).catch(cause => { if (current) setError(cause.message); });
    return () => { current = false; };
  }, [session?.sessionId, session?.playerId, hash, retry]);
  const source = result?.version.sourceHash === hash ? result : null;
  return <section className="active-rule-source" aria-label="战场正在运行的代码">
    <h3>战场正在运行什么？</h3>
    <p>{actor && actor.owner === session?.playerId ? `当前查看：${roleNames[actor.role]}。` : "本人小队。"}
      {hash ? "已发布的 TypeScript 每个模拟步控制本人小队；编辑草稿不会立即改变战场。" :
        `当前使用${player ? `「${presetNames[player.rule.preset]}」` : "行动"}预设，没有已发布的 TypeScript。下面的模板是待编辑草稿。`}
      发布后将替换本人整个小队的行动规则。</p>
    {hash && <>
      <p><code>{hash.slice(0, 12)}</code> · {player?.script?.entry} · 与本机草稿独立</p>
      {error ? <p role="alert">读取生效源码失败：{error} <button onClick={() => setRetry(n => n + 1)}>重试</button></p> :
        !source ? <p role="status">正在读取已发布源码…</p> : <>
          <label>生效源码文件 <select aria-label="生效源码文件" value={file} onChange={event => setFile(event.target.value)}>
            {Object.keys(source.project.files).map(name => <option key={name}>{name}</option>)}
          </select></label>
          <pre aria-label="当前生效 TypeScript"><code>{source.project.files[file]}</code></pre>
          <button disabled={busy} onClick={() => {
            if (!confirm) setConfirm(true);
            else { onEdit(source, file); setConfirm(false); }
          }}>{confirm ? "确认替换本机草稿并编辑" : "编辑这份生效代码"}</button>
          {confirm && <><span>将替换本机草稿，可通过「撤销上次替换」恢复；战场仍运行当前版本。</span>
            <button onClick={() => setConfirm(false)}>保留草稿</button></>}
        </>}
    </>}
  </section>;
}
