import { Crosshair, Maximize, Minus, Plus } from "lucide-react";
import { kinds, type Room, type State } from "./api";
import { position, useCamera } from "./camera";
import "./rooms.css";

const halls = [
  ["desk", "chair"],
  ["lantern", "plant"],
  ["lectern", "books"],
  ["chest", "plant"],
  ["chair", "books"],
  ["plant", "lantern"],
];
function Furnishings({ room, crowded }: { room: Room; crowded: boolean }) {
  // Neighbouring hexes differ by ±1, ±2 or ±3 in this ordering.
  const variant =
    (((room.q + 3 * room.r) % halls.length) + halls.length) % halls.length;
  const [main, detail] = halls[variant];
  const tower = room.tower > 0;
  return (
    <span
      aria-hidden
      className={`sc-art ${crowded ? "occupied" : ""} ${tower ? "fortified" : ""}`}
    >
      {tower && (
        <img
          alt=""
          className="sc-tower"
          src="/assets/p3-buildings/tower-upper.png"
        />
      )}
      {!(tower && crowded) && (
        <span className="sc-prop">
          {room.kind === "base" ? (
            <img alt="" src="/assets/p3-buildings/warehouse-upper.png" />
          ) : room.kind === "resource" ? (
            <img alt="" src="/assets/iso-v030-world/resource-cache.png" />
          ) : (
            <i
              className={`sc-sprite ${room.kind === "hall" ? main : room.kind}`}
            />
          )}
        </span>
      )}
      {room.kind === "hall" && !tower && !crowded && (
        <span className="sc-detail">
          <i className={`sc-sprite ${detail}`} />
        </span>
      )}
    </span>
  );
}

export function Board({
  state,
  selected,
  onSelect,
}: {
  state: State;
  selected?: Room;
  onSelect: (room: Room) => void;
}) {
  const { rooms, actors, player } = state;
  const home = rooms.find((r) => r.id === player.home);
  const { viewport, events, moved, current, focus, adjust, fitAll } = useCamera(
    rooms,
    selected,
  );
  const { x, y, scale } = current;
  return (
    <>
      <div
        ref={viewport}
        {...events}
        className={`sc-map ${scale < 0.63 ? "overview" : scale < 0.9 ? "compact" : ""}`}
      >
        <div
          className="sc-plane"
          style={{ transform: `scale(${scale}) translate(${-x}px,${-y}px)` }}
        >
          {rooms.map((room) => {
            const p = position(room);
            const units = actors.filter(
              (a) => a.roomId === room.id && a.hp > 0,
            );
            const team = units.filter((a) => a.owner === player.id);
            const allies = team.length;
            const portrait = allies === 1 ? team[0].role : "";
            const others = units.length - allies;
            const label = room === home ? "我方据点" : kinds[room.kind];
            const faction =
              room.owner === player.id ? "own" : room.owner ? "enemy" : "";
            const target = room.id === player.plan.target;
            return (
              <button
                key={room.id}
                aria-label={`${label} (${room.q}, ${room.r})${allies ? ` 己方 ${allies} 人` : ""}${others ? ` 敌方 ${others} 人` : ""}`}
                aria-pressed={room.id === selected?.id}
                className={`sc-room ${room.kind} ${faction} ${target ? "marked" : ""}`}
                style={{ left: p.x, top: p.y }}
                onPointerUp={(e) => {
                  // Touch browsers may omit click after a pinch. Only accept a clean tap.
                  if (e.isPrimary && e.button === 0 && !moved.current) onSelect(room);
                }}
                onClick={(e) => {
                  if (!e.detail) onSelect(room);
                }}
              >
                <span className="sc-tile" />
                <Furnishings room={room} crowded={!!units.length} />
                {units.length > 0 && (
                  <span className="sc-force" aria-hidden>
                    {!!allies && (
                      <span>
                        <i className={`sc-portrait ${portrait ?? ""}`} />
                        <b>{allies}</b>
                      </span>
                    )}
                    {!!others && (
                      <span>
                        <i className="sc-portrait peer" />
                        <b>{others}</b>
                      </span>
                    )}
                  </span>
                )}
                <span className="sc-caption">
                  {target ? "◎ " : ""}
                  {label}
                  {room.kind === "resource" && ` · ${room.resources}`}
                </span>
              </button>
            );
          })}
        </div>
      </div>
      <div className="sc-tools">
        <button title="缩小" aria-label="缩小" onClick={() => adjust(0.8)}>
          <Minus />
        </button>
        <button title="全图" aria-label="全图" onClick={fitAll}>
          <Maximize />
        </button>
        <button title="放大" aria-label="放大" onClick={() => adjust(1.25)}>
          <Plus />
        </button>
        <button
          title="定位据点"
          aria-label="定位据点"
          onClick={() => home && focus(position(home))}
        >
          <Crosshair />
        </button>
      </div>
    </>
  );
}
