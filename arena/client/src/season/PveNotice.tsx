import type { Room, State } from "./api";
import { alternateStock, encounter, pveText } from "./pve";

export function PveNotice({
  room,
  state,
  disabled,
  escort,
  avoid,
}: {
  room: Room;
  state: State;
  disabled: boolean;
  escort: () => void;
  avoid: (next: Room) => void;
}) {
  const text = pveText();
  const notice = encounter(room, state.actors, navigator.language);
  if (!notice) return null;
  const material = room.pve?.trigger === "resource_pressure";
  const alternate = material && alternateStock(state);
  return (
    <div className="sc-pve" data-pve={notice.kind}>
      <span role="status">{notice.label}</span>
      {material && (
        <div className="sc-row">
          <button disabled={disabled} onClick={escort}>
            {text.escort} · {text.en ? "Gatherer + scout" : "采集员与侦察员"}
          </button>
          {alternate && (
            <button
              disabled={disabled}
              onClick={() => {
                if (
                  window.confirm(
                    `${text.detour} (${alternate.q}, ${alternate.r})\n${text.confirm}`,
                  )
                )
                  avoid(alternate);
              }}
            >
              {text.detour} ({alternate.q}, {alternate.r})
            </button>
          )}
        </div>
      )}
    </div>
  );
}
