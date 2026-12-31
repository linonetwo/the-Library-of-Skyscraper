import type { ActionIntentDraft, ActorScriptView, RoomScriptView, RuleContext } from '@skyscraper/arena-script-sdk';

// 赛季在通用 SDK 视图上还提供据点、塔的耐久和本队研读成本。
export type Room = Omit<RoomScriptView, 'kind'> & { kind: string; tower?: number };
export type Tech = 'catalog' | 'logistics' | 'combat';
type Cost = { cargo: number; supplies: number; compute: number; memeFlow: number };
type Economy = Omit<Cost, 'cargo'> & { costs: Record<Tech, Cost | null> };
export type Study = { actorId: string; roomId: string; tech: Tech };
export type Order = ActionIntentDraft | { study: Study } | undefined;

export function observe(ctx: RuleContext) {
  const { home } = ctx.player as typeof ctx.player & { home: string };
  const { economy } = ctx.world as typeof ctx.world & { economy?: Economy };
  const rooms: readonly Room[] = ctx.world.rooms;
  const base = rooms.find(r => r.id === home);
  if (!base) return;
  const { id, materials } = ctx.player;
  const conflict = (ctx.player.phase ?? ctx.player.objective?.phase) === 'conflict';
  const enemies = ctx.world.actors.filter(a => a.owner !== id && a.hp > 0);
  const contested = (room: Room) => enemies.some(e => e.roomId === room.id);
  return { id, materials, rooms, base, conflict, economy, enemies, contested };
}

export type Turn = NonNullable<ReturnType<typeof observe>> & {
  actor: ActorScriptView;
  here: Room;
};

export function distance(a: Room, b: Room) {
  const q = a.q - b.q, r = a.r - b.r;
  return Math.max(Math.abs(q), Math.abs(r), Math.abs(q + r));
}

export function nearest(from: Room, rooms: Room[]) {
  return rooms.sort((a, b) => distance(from, a) - distance(from, b))[0];
}

export function move(t: Turn, target: Room): Order {
  if (t.here.id !== target.id)
    return { actorId: t.actor.id, type: 'move', roomId: target.id, priority: 1 };
}
