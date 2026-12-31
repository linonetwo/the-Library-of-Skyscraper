import { type Plan, type Tech, type State } from "./api";
import { action } from "./reports/decisions";

type Order = { type: string; target?: string | [string, Tech] };
export type Side = {
  tasks?: State["tasks"];
  preset?: Plan["preset"];
  sourceHash?: string;
  memoryBytes?: number;
  error?: string | null;
  orders?: Record<string, Order>;
};
export type Comparison = { tick: number; active: Side; draft: Side };

function describe(order?: Order) {
  if (!order) return "—";
  const { type, target } = order;
  if (Array.isArray(target))
    return action({ type, roomId: target[0], tech: target[1] });
  if (type === "climb") return action({ type, target });
  return action(
    type === "attack" ? { type, targetId: target } : { type, roomId: target },
  );
}
export function compareOrders({ active, draft }: Comparison) {
  const ids = new Set([
    ...Object.keys(active.orders ?? {}),
    ...Object.keys(draft.orders ?? {}),
  ]);
  return [...ids].map((id) => {
    const a = active.orders?.[id],
      b = draft.orders?.[id];
    return {
      id,
      online: describe(a),
      candidate: describe(b),
      changed:
        !!a &&
        !!b &&
        (a.type !== b.type ||
          JSON.stringify(a.target) !== JSON.stringify(b.target)),
    };
  });
}
