import { useEffect, useMemo, useState } from "react";
import { Crosshair, Maximize, Minus, Plus } from "lucide-react";
import { roleNames } from "../../roleTerms";
import { activity } from "../api";
import { loadArt, type Art } from "./art";
import type { HallView } from "./model";
import { useLens } from "./useLens";
import { ShelfEntry } from "./pages/ShelfEntry";
import { shelfIn, type HallState } from "./pages/shelf";

let art: Promise<Art> | undefined;
const names: Record<string, string> = {
  library: "藏书",
  energy: "工坊",
  habitat: "起居",
  reading: "阅览",
};
const spellStates: Record<string, string> = {
  reading: "研读",
  casting: "咏唱",
  recovering: "收势",
};
export default function Hall({
  view,
  state,
  tickMs,
}: {
  view: HallView;
  state: HallState;
  tickMs: number;
}) {
  const [assets, setAssets] = useState<Art>();
  const [failed, setFailed] = useState(false);
  const player = state.player.id;
  const shelf = useMemo(() => shelfIn(view, state), [view, state]);
  const {
    canvas,
    pin,
    locateShelf,
    events,
    following,
    floor,
    follow,
    changeFloor,
    adjust,
    fitAll,
  } = useLens(view, player, tickMs, assets, shelf, state.season.id);
  useEffect(() => {
    art ??= loadArt(canvas.current!);
    art.then(setAssets, () => {
      art = undefined;
      setFailed(true);
    });
  }, [canvas]);
  const team = view.actors.filter((a) => a.owner === player);
  const next =
    team[team.findIndex((a) => a.id === following?.id) + 1] ?? team[0];
  return (
    <>
      <canvas ref={canvas} {...events} aria-label="书厅等距实景">
        <i className="sc-portrait gatherer" aria-hidden />
        <i className="sc-portrait guard" aria-hidden />
      </canvas>
      {assets && shelf && (
        <ShelfEntry
          key={shelf.id}
          info={shelf}
          pin={pin}
          locate={locateShelf}
          following={following?.id}
        />
      )}
      {!assets && (
        <div className="sh-message">
          {failed ? "书厅贴图加载失败" : "正在展开书厅…"}
        </div>
      )}
      <div className="sh-levels sh-bar">
        {[...view.floors].reverse().map((f) => (
          <button
            key={f.floor}
            aria-pressed={floor === f.floor}
            onClick={() => changeFloor(f.floor)}
          >
            <b>{f.floor + 1} 层</b>
            <small>{names[f.kind]}</small>
          </button>
        ))}
      </div>
      <div className="sh-dock sh-bar">
        <button onClick={() => follow(next)} title="切换跟随队员">
          <Crosshair />
          {following ? (
            <span>
              <b>
                {following.owner === player ? "我方" : "对方"} ·{" "}
                {roleNames[following.role as keyof typeof roleNames] ??
                  following.role}
              </b>
              <small>
                {following.surface === "stair"
                  ? "楼梯"
                  : following.surface === "bridge"
                    ? "桥上"
                    : (spellStates[following.state] ??
                      activity[following.state] ??
                      following.state)}{" "}
                · 生命 {following.hp}
              </small>
            </span>
          ) : next ? (
            "跟随队员"
          ) : (
            "厅中心"
          )}
        </button>
        <button aria-label="拉远" onClick={() => adjust(0.8)}>
          <Minus />
        </button>
        <button aria-label="查看整厅" onClick={fitAll}>
          <Maximize />
        </button>
        <button aria-label="拉近" onClick={() => adjust(1.25)}>
          <Plus />
        </button>
      </div>
    </>
  );
}
