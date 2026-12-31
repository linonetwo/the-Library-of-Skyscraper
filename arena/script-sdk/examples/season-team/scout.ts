import { collect } from './gatherer.ts';
import { distance, move, nearest, type Order, type Room, type Tech, type Turn } from './shared.ts';

function claim(t: Turn, target: Room): Order {
  if (target !== t.here) return move(t, target);
  return { actorId: t.actor.id, type: 'claim', roomId: target.id, priority: 1 };
}

function research(t: Turn, shelf: Room, reserved?: string): Order {
  const { actor, economy } = t;
  if (!economy) return;
  // 可以调整研读顺序。满级的成本是 null；材料要由本人背到书架。
  const subjects: Tech[] = ['catalog', 'logistics', 'combat'];
  for (const tech of subjects) {
    const cost = economy.costs[tech];
    if (!cost || economy.supplies < cost.supplies || economy.compute < cost.compute
      || economy.memeFlow < cost.memeFlow || actor.cargoCapacity < cost.cargo) continue;
    if (actor.cargo < cost.cargo) return collect(t, reserved);
    if (t.here !== shelf) return move(t, shelf);
    return { study: { actorId: actor.id, roomId: shelf.id, tech } };
  }
}

export function scout(t: Turn, reserved?: string): Order {
  const { actor, base, here, rooms, id } = t;
  const core = rooms.find(r => r.kind === 'core');
  if (t.conflict && core && core.owner !== id) return claim(t, core);

  // 守卫建好塔后再离开书架取料，避免中断控制收入。
  const holding = here.owner === id && !here.tower && (here.kind === 'shelf' || here.kind === 'core');
  if (holding && !actor.cargo) return;
  const shelf = nearest(here, rooms.filter(r => r.owner === id && !t.contested(r)
    && (r.kind === 'shelf' || r.kind === 'core')));
  if (shelf) {
    const order = research(t, shelf, reserved);
    if (order) return order;
  }
  // 研读条件变了，余料入库。
  if (actor.cargo > 0) return here === base
    ? { actorId: actor.id, type: 'deliver', priority: 1 } : move(t, base);
  const nearby = rooms.filter(r => distance(base, r) <= 3);
  const target = nearest(base, nearby.filter(r => r.kind === 'shelf' && r.owner !== id))
    ?? nearest(base, nearby.filter(r => r.kind === 'resource' && r.owner !== id));
  if (target) return claim(t, target);
  return move(t, shelf ?? base);
}
