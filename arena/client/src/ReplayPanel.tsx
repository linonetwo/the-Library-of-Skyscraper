import { replayClaims } from "./replayClaims";
import { useMemo, useState } from "react";
import { createPortal } from "react-dom";
import MapCanvas from "./MapCanvas";
import { useDialog } from "./useDialog";
import { useReplay, type ReplayOperationTarget } from "./useReplay";
import type { Session } from "./types";
import ReplayRules from "./ReplayRules";

export default function ReplayPanel({ session, onClose, target, operationTarget }: { session: Session; onClose: () => void; target?: import("./eventReplay").EventFocus | null; operationTarget?: ReplayOperationTarget | null }) {
  const dialog = useDialog(onClose);
  const replay = useReplay(session, target, operationTarget);
  const [selected, setSelected] = useState<string | null>(null);
  const [showAllClaims, setShowAllClaims] = useState(false);
  const [ownSelected, setOwnSelected] = useState<string | null>(null);
  const [selectedRoom, setSelectedRoom] = useState<string | null>(null);
  const [focusIntent,setFocusIntent]=useState<import("./cameraController").FocusIntent>();
  const snapshot = replay.frame?.snapshot ?? null;
  const ownActors = snapshot?.actors.filter(actor => actor.owner === session.playerId) ?? [];
  const focusActor = (id: string) => { setOwnSelected(id); setSelected(id); setSelectedRoom(null); setFocusIntent(old => ({kind:"actor", id, revision:(old?.revision ?? 0)+1})); };
  const claims = useMemo(() => {
    return replayClaims(replay.timeline);
  }, [replay.timeline]);
  return createPortal(
    <div className="modal-backdrop">
      <section ref={dialog} className="modal replay-panel" role="dialog" aria-modal="true"
        aria-labelledby="replay-title" tabIndex={-1}
        style={{ width: "min(1000px, 94vw)", maxWidth: "1000px" }}>
        <header style={{ display: "flex", justifyContent: "space-between", alignItems: "center" }}>
          <div><span className="eyebrow">CHRONICLE · REPLAY</span><h2 id="replay-title">书苑行迹 · 赛局回放</h2></div>
          <button onClick={onClose}>返回实时赛局</button>
        </header>
        {replay.error && <p role="alert">{replay.error}</p>}
        {replay.timeline ? <>
          {operationTarget && <p role="status">{replay.operationLocated ? `已定位录制操作 ${operationTarget.operationIndex} · 版本 ${operationTarget.sourceHash.slice(0, 12)}` : `这份录制中未找到操作 ${operationTarget.operationIndex}`}</p>}
          {target && <p role="status">{replay.eventLocated
            ? `已定位事件 #${target.event.id} · T${target.event.tick} · ${target.event.message}`
            : `录制中未找到事件 #${target.event.id} · T${target.event.tick}；可用录制范围：操作 ${replay.timeline.frames[0]?.operationIndex}–${replay.timeline.frames.at(-1)?.operationIndex}，T${replay.timeline.frames[0]?.tick}–T${replay.timeline.frames.at(-1)?.tick}（按操作顺序，可能含重置）。可继续正常播放。`}</p>}
          <p>初始视角：全图总览 · 选择本人单位后跟随</p>
          <div style={{display:"flex", gap:8, flexWrap:"wrap", margin:"12px 0"}}>
            <label>本帧本人单位 <select aria-label="回放本人单位" value={ownSelected ?? ""} onChange={event => focusActor(event.target.value)}>
              <option value="" disabled>选择单位跟随</option>
              {ownSelected && !ownActors.some(actor => actor.id === ownSelected) && <option value={ownSelected}>{ownSelected}（本帧不可用）</option>}
              {ownActors.map(actor => <option key={actor.id} value={actor.id}>{{scout:"探路员",gatherer:"采集员",guard:"守卫"}[actor.role]} · HP {actor.hp}</option>)}
            </select></label>
            <button disabled={!ownSelected || !ownActors.some(actor => actor.id === ownSelected)} onClick={() => ownSelected && focusActor(ownSelected)}>恢复跟随所选单位</button>
            {!ownActors.length && <span role="status">本帧没有本人单位</span>}
            {selected && !snapshot?.actors.some(actor => actor.id === selected) && <span role="status">所选单位在本帧缺失</span>}
          </div>
          <details><summary>录制争点事件（{claims.length}）</summary>
            <label><input type="checkbox" checked={showAllClaims} onChange={event => setShowAllClaims(event.target.checked)} />显示全部录制进度</label>
            {claims.filter(claim => showAllClaims || claim.event.tactical?.phase !== "progress").map(claim => <button key={claim.operationIndex+":"+claim.event.id} onClick={() => {
              replay.seek(claim.index);
              const id = claim.event.tactical!.targetId;
              const frame = replay.timeline!.frames[claim.index];
              setSelectedRoom(id);
              if (frame.snapshot.rooms.some(room => room.id === id)) setFocusIntent(old => ({kind:"room",id,revision:(old?.revision??0)+1}));
            }}>操作 {claim.operationIndex} · T{claim.event.tick} · {replay.timeline!.frames[claim.index].snapshot.rooms.find(room => room.id === claim.event.tactical!.targetId)?.name ?? "历史房间缺失"} · {({applied:"争夺指令已接受",started:"开始争夺",contested:"争夺中",captured:"占领完成",progress:"占领推进",rejected:"争夺被拒绝",approaching:"接近争点",reset:"争夺进度重置",interrupted:"争夺中断"} as Record<string,string>)[claim.event.tactical!.phase] ?? "争夺记录"}</button>)}
            {!showAllClaims && claims.length > 0 && claims.every(claim => claim.event.tactical?.phase === "progress") && <p>此录制只有推进记录；勾选“显示全部录制进度”查看。</p>}
            {!claims.length && <p>录制中没有 claim 争点事件</p>}
          </details>
          {selectedRoom && !snapshot?.rooms.some(room => room.id === selectedRoom) && <p role="status">目标房间在本帧缺失：{selectedRoom}</p>}
          <div style={{ position: "relative", height: "min(52vh, 540px)", background: "#172b2e", borderRadius: "16px", overflow: "hidden" }}>
            <MapCanvas snapshot={snapshot} presentationPaused={!replay.playing} selected={selected} selectedRoom={selectedRoom}
              zoom={1} showRoutes focusIntent={focusIntent}
              onSelect={id=>{setSelected(id);setSelectedRoom(null);setFocusIntent(old=>({kind:"actor",id,revision:(old?.revision??0)+1}));}} onRoom={id=>{setSelectedRoom(id);setFocusIntent(old=>({kind:"room",id,revision:(old?.revision??0)+1}));}} />
          </div>
          <div style={{ display: "flex", alignItems: "center", gap: "12px", marginTop: "16px", flexWrap: "wrap" }}>
            <button onClick={replay.toggle}>{replay.playing ? "暂停回放" : "播放回放"}</button>
            <label>播放速度 <select aria-label="回放速度" value={replay.speed} onChange={(e) => replay.setSpeed(Number(e.target.value))}>
              {[0.5, 1, 2, 4].map((speed) => <option key={speed} value={speed}>{speed}×</option>)}
            </select></label>
            <span>操作 {replay.frame?.operationIndex} / {replay.lastIndex} · T{replay.frame?.tick}</span>
          </div>
          <input style={{ width: "100%", marginTop: "14px" }} type="range" aria-label="回放进度"
            min={0} max={replay.lastIndex} value={replay.index} step={1}
            onChange={(e) => replay.seek(Number(e.target.value))} />
          <p>按录制操作顺序播放 · 重置前后的行迹连续保留 · 实时赛局继续独立运行</p>
          <p>{snapshot?.events.at(-1)?.message || "赛局初始状态"}</p>
          {replay.frame && <ReplayRules timeline={replay.timeline} frame={replay.frame} onSeek={replay.seek} />}
        </> : !replay.error && <p>正在重演赛局行迹…</p>}
      </section>
    </div>,
    document.body,
  );
}
