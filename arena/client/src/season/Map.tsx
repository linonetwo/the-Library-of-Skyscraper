import { useEffect, useRef, useState } from "react";
import { Crosshair, Minus, Plus } from "lucide-react";
import { kinds, type Room, type State } from "./api";

const position = ({ q, r }: Pick<Room, "q" | "r">) => ({
  x: (q + r / 2) * 164,
  y: r * 106,
});
const assets = "/assets/";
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
  const home = rooms.find((r) => r.id === player.home) ?? rooms[0];
  const [center, setCenter] = useState(() =>
    home ? position(home) : { x: 0, y: 0 },
  );
  const [scale, setScale] = useState(() => (innerWidth < 600 ? 0.76 : 1));
  const q = selected?.q,
    r = selected?.r;
  useEffect(() => {
    if (q !== undefined && r !== undefined) setCenter(position({ q, r }));
  }, [q, r]);
  const drag = useRef<{
    id: number;
    x: number;
    y: number;
    start: typeof center;
    moved: boolean;
  } | null>(null);
  const zoom = (delta: number) =>
    setScale((s) => Math.min(2, Math.max(0.32, s + delta)));
  return (
    <>
      <div
        className="sc-map"
        onWheel={(e) => zoom(-Math.sign(e.deltaY) * 0.1)}
        onPointerDown={(e) => {
          if (!e.isPrimary) return;
          drag.current = {
            id: e.pointerId,
            x: e.clientX,
            y: e.clientY,
            start: center,
            moved: false,
          };
        }}
        onPointerCancel={() => (drag.current = null)}
        onPointerMove={(e) => {
          const d = drag.current;
          if (!d || d.id !== e.pointerId || !e.buttons) return;
          const x = d.x - e.clientX,
            y = d.y - e.clientY;
          if (!d.moved && Math.hypot(x, y) < 6) return;
          e.currentTarget.setPointerCapture(e.pointerId);
          d.moved = true;
          setCenter({ x: d.start.x + x / scale, y: d.start.y + y / scale });
        }}
      >
        <div
          className="sc-plane"
          style={{
            transform: `scale(${scale}) translate(${-center.x}px,${-center.y}px)`,
          }}
        >
          {[...rooms]
            .sort((a, b) => a.r - b.r)
            .map((room) => {
              const { x, y } = position(room);
              const units = actors.filter((a) => a.roomId === room.id);
              const mine = room.owner === player.id;
              const focus = selected?.id === room.id;
              const target = player.plan.target === room.id;
              const label =
                room.id === player.home ? "我方据点" : kinds[room.kind];
              return (
                <button
                  key={room.id}
                  aria-label={`${label} ${room.id}`}
                  aria-pressed={focus}
                  className={`sc-room ${room.kind} ${mine ? "own" : room.owner ? "enemy" : ""}`}
                  style={{ left: x, top: y }}
                  onClick={(e) => {
                    if (e.detail && drag.current?.moved) return;
                    setCenter({ x, y });
                    onSelect(room);
                  }}
                >
                  <span className="sc-tile" />
                  <span className="sc-art">
                    {room.kind === "base" ? (
                      <img src={assets + "p3-buildings/warehouse-upper.png"} />
                    ) : room.kind === "resource" ? (
                      <img src={assets + "iso-v030-world/resource-cache.png"} />
                    ) : (
                      <i className={`sc-sprite ${room.kind}`} />
                    )}
                    {room.kind === "hall" && (
                      <i
                        className={`sc-sprite detail ${Math.abs(room.q + room.r) % 2 ? "plant" : "books"}`}
                      />
                    )}
                    {room.tower > 0 && (
                      <img
                        className="sc-tower"
                        src={assets + "p3-buildings/tower-upper.png"}
                      />
                    )}
                    {units.slice(0, 3).map((a, i) => (
                      <img
                        key={a.id}
                        style={{ left: 54 + i * 18 }}
                        className={`sc-unit ${a.owner === player.id ? "ally" : ""}`}
                        src={assets + "iso-v030-world/inkguard-SW.png"}
                      />
                    ))}
                  </span>
                  <span className="sc-caption">
                    {target && "◎ "}
                    {label}
                    {room.resources > 0 && ` · ${room.resources}`}
                  </span>
                  {units.length > 0 && (
                    <span className="sc-force">
                      {[
                        player.id,
                        ...new Set(
                          units
                            .map((a) => a.owner)
                            .filter((id) => id !== player.id),
                        ),
                      ].map((id) => {
                        const count = units.filter(
                          (a) => a.owner === id,
                        ).length;
                        return (
                          count > 0 && (
                            <b
                              key={id}
                              className={id === player.id ? "ally" : ""}
                            >
                              {count}
                            </b>
                          )
                        );
                      })}
                    </span>
                  )}
                </button>
              );
            })}
        </div>
      </div>
      <div className="sc-tools">
        <button aria-label="放大" onClick={() => zoom(0.16)}>
          <Plus />
        </button>
        <button aria-label="缩小" onClick={() => zoom(-0.16)}>
          <Minus />
        </button>
        <button
          aria-label="定位据点"
          onClick={() => home && setCenter(position(home))}
        >
          <Crosshair />
        </button>
      </div>
    </>
  );
}
