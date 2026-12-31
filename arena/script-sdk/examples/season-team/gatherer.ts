import { distance, move, type Order, type Turn } from './shared.ts';

// 先采脚下的余量；选新材料点时，先看离据点多近，再看离本人多近。
export function collect(t: Turn, reserved?: string): Order {
  const { actor, here, rooms, base } = t;
  const stock = rooms.filter(r => r.kind === 'resource' && r.resources > 0
    && r.id !== reserved && !t.contested(r));
  if (stock.includes(here)) return { actorId: actor.id, type: 'gather', priority: 1 };
  const target = stock.sort((a, b) => distance(base, a) - distance(base, b)
    || distance(here, a) - distance(here, b))[0];
  if (target) return move(t, target);
}

export function gatherer(t: Turn): Order {
  const { actor, here, base } = t;
  if (actor.cargo > 0 && here === base)
    return { actorId: actor.id, type: 'deliver', priority: 1 };
  if (actor.cargo >= actor.cargoCapacity || (actor.cargo > 0 && !here.resources))
    return move(t, base);
  return collect(t) ?? move(t, base);
}
