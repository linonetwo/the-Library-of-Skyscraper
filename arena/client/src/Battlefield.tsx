import ExpeditionResult from "./ExpeditionResult";
import {
  Compass,
  Plus,
  Minus,
  ChevronRight,
  ArrowUpRight,
  Layers3,
} from "lucide-react";
import MapCanvas from "./MapCanvas";

import { useArena } from "./ArenaWorkspace";
import RoomPopup from "./RoomPopup";
import JournalPanel from "./JournalPanel";
import RuleEditor from "./RuleEditor";
export default function Battlefield() {
  const {
    snapshot,
    session,
    mobilityChoice,
    setMobilityChoice,
    busy,
    start,
    openAiEditor,
    resume,
    expeditions,
    selected,
    selectedRoom,
    focusIntent,
    setSelectedRoom,
    zoom,
    setZoom,
    showRoutes,
    setShowRoutes,
    view,
    setView,
    setLobby,
    room,
    selectActor,
    tacticalMapPick,selectMapRoom,
  } = useArena();


  return (
    <section className="battle-section">
      <div className="section-heading">
        <div>
          <span className="eyebrow">THE FIRST EXPEDITION</span>
          <h2>
            {view === "rules"
              ? "AI 工作台"
              : view === "journal"
                ? "书苑行记"
                : "无尽书库 · 初始层"}
          </h2>
        </div>
        <div className="phase-tag">
          <span />
          {snapshot?.phase === "settled"
            ? "远征已结束"
            : snapshot
              ? "探索阶段"
              : "等待启程"}
          <small>
            {snapshot
              ? `TICK ${String(snapshot.tick).padStart(4, "0")}`
              : "SECTOR 01"}
          </small>
        </div>
      </div>
      <div className="map-shell">
        <div className="map-topline">
          <span>
            <Compass size={14} /> 第一书库 /
            {snapshot ? (
              <select
                className="room-select"
                aria-label="定位地图房间"
                value={selectedRoom || ""}
                onChange={(event) =>
                  setSelectedRoom(event.target.value || null)
                }
              >
                <option value="">选择房间</option>
                {snapshot.rooms.map((item) => (
                  <option key={item.id} value={item.id}>
                    {item.name}
                  </option>
                ))}
              </select>
            ) : (
              "书苑地块"
            )}
          </span>
          <button
            className={showRoutes ? "enabled" : ""}
            onClick={() => setShowRoutes(!showRoutes)}
            aria-pressed={showRoutes}
          >
            <Layers3 size={14} /> 资源线
          </button>
        </div>
        <MapCanvas
          mobilityChoice={mobilityChoice}
          onMobilityEdge={(edgeId) => {
            const edge = snapshot?.worldMap?.mobilityEdges?.find((edge) => edge.edgeId === edgeId);
            if (edge) setMobilityChoice({ kind: edge.kind, edgeId });
          }}
          suspended={view !== "map"}
          focusIntent={focusIntent}
          snapshot={snapshot}
          selected={selected}
          selectedRoom={selectedRoom}
          zoom={zoom}
          showRoutes={showRoutes}
          onSelect={selectActor}
          onRoom={selectMapRoom}
          tacticalPick={tacticalMapPick}
        />
        <div className="map-compass">
          <span>N</span>
          <Compass size={46} strokeWidth={0.8} />
        </div>
        {!snapshot && (
          <div className="entry-card">
            <span className="eyebrow">A WORLD BETWEEN THE PAGES</span>
            <h2>
              万卷之中，
              <br />
              启程一场远征。
            </h2>
            <p>
              编组你的巡书小队，探索层叠书库。
              <br />
              让规则引领行动，让知识成为力量。
            </p>
            <div className="entry-actions">
              <button onClick={() => location.assign("/?view=season")}>持续多人赛季</button>
              <button disabled={busy} onClick={() => void start("training", false, "map", "seal-contest")}>开启战术演练</button>
              <button
                className="primary"
                disabled={busy}
                onClick={() => void start("training")}
              >
                {busy ? "正在准备书库…" : "开启训练远征"}
                <ArrowUpRight size={17} />
              </button>
              <button
                className="primary"
                disabled={busy}
                aria-describedby="ai-entry-description"
                onClick={() => void openAiEditor()}
              >
                AI 模块编辑 <ArrowUpRight size={17} />
              </button>
            </div>
            <p id="ai-entry-description">编排行为模块与状态图，试跑后发布 · <a href="?view=rules">编辑器直达链接</a></p>
            <button className="text-button" onClick={() => setLobby(true)}>
              或加入联机赛局 <ChevronRight size={13} />
            </button>
            {expeditions[0] && (
              <button
                className="text-button"
                disabled={busy}
                onClick={() => void resume(expeditions[0].session)}
              >
                继续上次远征 <ChevronRight size={13} />
              </button>
            )}
          </div>
        )}
        <ExpeditionResult />
        <div className="map-bottomline">
          <span>
            <i className="legend-dot friendly" /> 我方小队
            <i className="legend-dot danger" /> PVE 威胁
            <i className="legend-dot objective" /> 目标书库
          </span>
          <div className="zoom-controls">
            <button
              aria-label="缩小地图"
              onClick={() => setZoom(Math.max(0.6, zoom - 0.1))}
            >
              <Minus size={15} />
            </button>
            <span>{Math.round(zoom * 100)}%</span>
            <button
              aria-label="放大地图"
              onClick={() => setZoom(Math.min(1.8, zoom + 0.1))}
            >
              <Plus size={15} />
            </button>
          </div>
        </div>
        {room && view === "map" && <RoomPopup room={room} />}
        {view !== "map" && (
          <button
            className="overlay-close"
            aria-label="关闭面板"
            onClick={() => setView("map")}
          >
            返回地图 ×
          </button>
        )}
        {view === "rules" && session && (
          <div className="workspace-overlay">
            <RuleEditor key={`${session.sessionId}/${session.playerId}`} />
          </div>
        )}
        {view === "journal" && <JournalPanel />}
      </div>
    </section>
  );
}
