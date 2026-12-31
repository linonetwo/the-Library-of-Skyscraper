import ExpeditionResult from "./ExpeditionResult";
import {
  Compass,
  Plus,
  Minus,
  Layers3,
} from "lucide-react";
import MapCanvas from "./MapCanvas";
import MainMenu from "./menu/MainMenu";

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
        {!snapshot && <MainMenu />}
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
