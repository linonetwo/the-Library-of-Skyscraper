import type { Room, State } from "./api";
import { alternateStock, encounter } from "./pve";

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
  const notice = encounter(room, state.actors);
  if (!notice) return null;
  const material = room.pve?.trigger === "resource_pressure";
  const alternate = material && alternateStock(state);
  return (
    <div className="sc-row sc-pve" data-pve={notice.kind}>
      <span role="status">{notice.label}</span>
      {material && (
        <button disabled={disabled} onClick={escort}>
          护送示例
        </button>
      )}
      {alternate && (
        <button disabled={disabled} onClick={() => avoid(alternate)}>
          绕开
        </button>
      )}
    </div>
  );
}
