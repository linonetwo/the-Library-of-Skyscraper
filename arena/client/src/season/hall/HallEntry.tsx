import { lazy, Suspense, useEffect, useRef, useState } from "react";
import { ArrowLeft, DoorOpen } from "lucide-react";
import {
  endpoint,
  kinds,
  request,
  RequestError,
  saved,
  type Room,
} from "../api";
import type { HallView } from "./model";
import type { HallState } from "./pages/shelf";
import "./hall.css";

const Hall = lazy(() => import("./Hall"));

type Props = { room: Room; state: HallState };

export function HallEntry({ room, state }: Props) {
  const [open, setOpen] = useState(false);
  const [notice, setNotice] = useState("");
  useEffect(() => {
    if (!notice) return;
    const timer = setTimeout(() => setNotice(""), 3500);
    return () => clearTimeout(timer);
  }, [notice]);
  return (
    <>
      <div className="sh-entry">
        {notice && <span role="status">{notice}</span>}
        <button className="sc-gold" onClick={() => setOpen(true)}>
          <DoorOpen />
          进入书厅
        </button>
      </div>
      {open && (
        <RoomDialog
          room={room}
          state={state}
          leave={(message = "") => {
            setOpen(false);
            setNotice(message);
          }}
        />
      )}
    </>
  );
}

function RoomDialog({
  room,
  state,
  leave,
}: Props & { leave: (message?: string) => void }) {
  const {
    season,
    player: { id: player },
  } = state;
  const dialog = useRef<HTMLDialogElement>(null);
  const [view, setView] = useState<HallView>();
  const [error, setError] = useState("");
  const [retry, setRetry] = useState(0);
  useEffect(() => {
    const element = dialog.current!;
    element.showModal();
    return () => element.close();
  }, []);

  useEffect(() => {
    const seat = saved(season.id);
    if (seat?.playerId !== player) {
      leave("请重新确认战区席位");
      return;
    }
    let active = true;
    const path = `${endpoint(season.id)}/rooms${endpoint(room.id)}/hall`;
    request<HallView>(path, seat)
      .then((next) => {
        if (!active) return;
        if (
          next.roomId !== room.id ||
          next.version !== "atrium-v1" ||
          next.tick < season.tick
        )
          throw Error("书厅与战况不同步");
        setView(next);
        setError("");
      })
      .catch((e) => {
        if (!active) return;
        if (e instanceof RequestError && [401, 403, 404].includes(e.status))
          return leave(e.status === 404 ? "书厅不在视野内" : "无法查阅书厅");
        setView(undefined);
        setError(e.message);
      });
    return () => {
      active = false;
    };
  }, [season.id, season.tick, player, room.id, retry]);

  return (
    <dialog
      className="sh-dialog"
      ref={dialog}
      aria-label="书厅"
      onCancel={() => leave()}
    >
      <div className="sh-title sh-bar">
        <button onClick={() => leave()}>
          <ArrowLeft />
          战略图
        </button>
        <strong>
          {kinds[room.kind]} · {room.q}, {room.r}
        </strong>
        {view && <small>第 {view.tick} 刻</small>}
      </div>
      {error ? (
        <div className="sh-message" role="alert">
          {error}
          <button
            onClick={() => {
              setError("");
              setRetry(retry + 1);
            }}
          >
            重试
          </button>
        </div>
      ) : view ? (
        <Suspense fallback={<div className="sh-message">正在展开书厅…</div>}>
          <Hall
            key={view.layoutId}
            view={view}
            state={state}
            tickMs={season.tickSeconds * 1000}
          />
        </Suspense>
      ) : (
        <div className="sh-message">正在查阅书厅…</div>
      )}
    </dialog>
  );
}
