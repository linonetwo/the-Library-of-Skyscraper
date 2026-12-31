import { actorName, coordinates, type State } from "../api";
import { ledger } from "./ledger";

export function FacilityLog({
  frame,
  actors,
  playerId,
}: {
  frame: Parameters<typeof ledger>[0];
  actors: State["actors"];
  playerId: string;
}) {
  const { rows, omitted } = ledger(frame, playerId);
  if (!rows.length && !omitted) return null;
  return (
    <section className="sr-decision" aria-label="设施损益">
      <b>设施损益 · 第 {frame.tick} 拍</b>
      {rows.map((row, index) => {
        const self = actors.find(
          (a) => a.owner === playerId && a.id === row.actorId,
        );
        return (
          <small key={index}>
            {[
              coordinates(row.roomId),
              self && actorName(self),
              row.label,
              row.hp,
              row.spent > 0 && `建材 −${row.spent}`,
            ].filter(Boolean).join(" · ")}
          </small>
        );
      })}
      {omitted > 0 && <small>另有 {omitted} 处未获收益，明细已省略</small>}
    </section>
  );
}
