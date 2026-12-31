import { ChevronLeft, ScrollText } from "lucide-react";
import { archivedSeats, type Directory, type Seat } from "../api";
import { Scorecard } from "./Scorecard";

const opened = (seat: Seat) => Number(/-(\d+)$/.exec(seat.seasonId)?.[1]) || 0;
function label(seat: Seat) {
  const time = opened(seat);
  const date = time
    ? new Date(time * 1000).toLocaleString("zh-CN", {
        year: "numeric",
        month: "numeric",
        day: "numeric",
        hour: "2-digit",
        minute: "2-digit",
      })
    : "已加入的战区";
  return `${date} · ${seat.playerId}`;
}

export function ArchiveList({
  list,
  open,
}: {
  list: Directory;
  open: (seat: Seat) => void;
}) {
  const seats = archivedSeats(list).sort((a, b) => opened(b) - opened(a));
  if (!seats.length) return null;
  return (
    <details className="sr-archives">
      <summary>归档战报 · {seats.length} 场</summary>
      {seats.map((seat) => (
        <button key={seat.seasonId} onClick={() => open(seat)}>
          <ScrollText />
          {label(seat)}
        </button>
      ))}
    </details>
  );
}

export function ArchiveReport({
  seat,
  back,
}: {
  seat: Seat;
  back: () => void;
}) {
  return (
    <div className="sc-gate sr-archive">
      <button onClick={back}>
        <ChevronLeft />
        返回赛季
      </button>
      <h2>归档战报</h2>
      <small>{label(seat)}</small>
      <Scorecard seat={seat} />
    </div>
  );
}
