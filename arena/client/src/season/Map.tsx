import { Crosshair, Maximize, Minus, Plus, ShieldAlert, Shield } from "lucide-react";
import { kinds, type Room, type State } from "./api";
import { encounter, isPveGuard } from "./pve";
import { position, useCamera } from "./camera";
import { openingRoom } from "./openingRoom";
import { HallEntry } from "./hall/HallEntry";
import "./rooms.css";
import "./pve.css";

const halls = [
  ["desk", "chair"],
  ["lantern", "plant"],
  ["lectern", "books"],
  ["desk", "plant"],
  ["chair", "books"],
  ["plant", "lantern"],
];
const stations = {
  base: ["desk", "lantern"],
  resource: ["chest", "books"],
  shelf: ["shelf", "lantern"],
  core: ["lantern", "shelf"],
};

function Inlay({ kind }: { kind: Room["kind"] }) {
  return (
    <svg className="sc-inlay" aria-hidden viewBox="0 0 162 132" fill="none">
      <path d="M81 6 156 37V95L81 126 6 95V37Z" />
      <path d="M12 53V41L43 28M119 28 150 41V53M12 79V91L43 104M119 104 150 91V79" />
      <path
        d="M6 58 10 66 6 74 2 66ZM156 58 160 66 156 74 152 66ZM72 10 81 6 90 10 81 14Z"
        fill="currentColor"
      />
      {(kind === "base" || kind === "core") && (
        <g strokeWidth="1.2">
          <ellipse cx="81" cy="69" rx="59" ry="36" />
          <ellipse cx="81" cy="69" rx="55" ry="32" strokeDasharray="1 4" />
          <path d="M81 17 88 55 148 69 88 76 81 112 74 76 14 69 74 55Z" />
        </g>
      )}
    </svg>
  );
}

function Furnishings({ room, crowded }: { room: Room; crowded: boolean }) {
  // Neighbouring hexes differ by ±1, ±2 or ±3 in this ordering.
  const variant =
    (((room.q + 3 * room.r) % halls.length) + halls.length) % halls.length;
  const [main, detail] =
    room.kind === "hall" ? halls[variant] : stations[room.kind];
  const tower = room.tower > 0;
  const empty = room.kind === "resource" && room.resources === 0;
  return (
    <span
      aria-hidden
      data-depleted={empty || undefined}
      data-lamplit={main === "lantern" || detail === "lantern" || undefined}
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
          <i className={`sc-sprite ${main}`} />
        </span>
      )}
      {!tower && !crowded && !empty && (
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
    openingRoom(state),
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
            const present = actors.filter(
              (a) => a.roomId === room.id && a.hp > 0,
            );
            const notice = encounter(room, present, navigator.language);
            const units = present.filter((a) => !isPveGuard(a));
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
                aria-label={`${label} (${room.q}, ${room.r})${allies ? ` 己方 ${allies} 人` : ""}${others ? ` 敌方 ${others} 人` : ""}${notice ? " " + notice.label : ""}`}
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
                <Inlay kind={room.kind} />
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
                {notice?.badge ? (
                  <span className="sc-caption sc-pve-badge" data-pve={notice.kind}>
                    {notice.kind === "guard" ? <Shield /> : <ShieldAlert />}
                    {notice.badge}
                  </span>
                ) : (
                  <span className="sc-caption">
                    {room.pve?.trigger === "resource_pressure" && (
                      <ShieldAlert className="sc-pve-hint" />
                    )}
                    {target ? "◎ " : ""}
                    {label}
                    {room.kind === "resource" && <b>{room.resources}</b>}
                  </span>
                )}
              </button>
            );
          })}
        </div>
      </div>
      {selected && rooms.some((r) => r.id === selected.id) && (
        <HallEntry
          key={`${state.season.id}:${player.id}:${selected.id}`}
          room={selected}
          state={state}
        />
      )}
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
