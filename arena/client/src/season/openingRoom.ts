import type { Room, State } from "./api";

// Use a real room at the centre of the squad. The midpoint of two detached
// visibility islands can lie entirely in unexplored space.
export function openingRoom({ actors, rooms, player }: Pick<State, "actors" | "rooms" | "player">) {
  const squad = actors
    .filter((a) => a.owner === player.id && a.hp > 0)
    .map((a) => rooms.find((r) => r.id === a.roomId))
    .filter((r): r is Room => !!r);
  const distance = ({ q, r }: Room) => squad.reduce(
    (sum, b) => sum + Math.max(Math.abs(q-b.q), Math.abs(r-b.r), Math.abs(q+r-b.q-b.r)), 0,
  );
  return squad.sort((a,b)=>distance(a)-distance(b))[0]
    ?? rooms.find((r)=>r.id===player.home);
}
