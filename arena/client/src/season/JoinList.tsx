import {
  joinRestriction,
  phases,
  saved,
  seasonDate,
  type Directory,
  type Seat,
} from "./api";
import { CopyInvite } from "./Invite";
import { seatText } from "./seatLabels";

export function JoinList({
  list,
  invite,
  joining,
  join,
  archive,
}: {
  list: Directory;
  invite: string | null;
  joining: boolean;
  join: (id: string, resume: Seat | null) => void;
  archive: (seat: Seat) => void;
}) {
  const choices =
    invite === null
      ? list.seasons
      : list.seasons.filter((s) => s.id === invite);
  if (!choices.length) {
    if (invite === null) return <>暂无开放战区</>;
    const seat = saved(invite);
    return (
      <>
        <p>邀请的场次已结束或不存在。</p>
        {seat && <button onClick={() => archive(seat)}>查看归档战报</button>}
      </>
    );
  }
  return choices.map((s) => {
    const resume = saved(s.id);
    const restriction = joinRestriction(s, list.now);
    const recover = list.joinMode === "edge" && s.admissionPaused;
    return (
      <div className="sc-entry" key={s.id}>
        <button
          className="sc-join"
          disabled={joining || (!resume && !recover && !!restriction)}
          onClick={() => join(s.id, resume)}
        >
          <span>
            <strong>
              {seasonDate(s.opensAt)} · {phases[s.phase]}
            </strong>
            <br />
            {s.players}/{s.capacity} {seatText.seats}　{seasonDate(s.endsAt)} 结算
            {s.bots != null && <br />}
            {seatText.counts(s)}
            {s.reason && <small>{s.reason}</small>}
          </span>
          <b>{resume ? "继续" : recover ? "恢复席位" : (restriction ?? "加入战区")}</b>
        </button>
        {!restriction && <CopyInvite id={s.id} compact />}
      </div>
    );
  });
}
