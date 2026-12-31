import { distance, move, nearest, type Order, type Room, type Turn } from './shared.ts';

function maintain(t: Turn, target: Room): Order {
  const actorId = t.actor.id;
  if (target !== t.here) return move(t, target);
  if (!target.tower && t.materials >= 20)
    return { actorId, type: 'build', roomId: target.id, kind: 'tower', priority: 1 };
  if (target.tower && target.tower < 100 && t.materials >= 2)
    return { actorId, type: 'repair', buildingId: target.id, priority: 1 };
}

export function guard(t: Turn): Order {
  const { base, here, rooms } = t;
  // 据点遇袭先回防，再支援附近的交战点。同房攻击由 main.ts 统一处理。
  if (t.contested(base)) return move(t, base);
  const battle = nearest(here, rooms.filter(r => t.contested(r) && r.kind !== 'base'
    && (r.owner === t.id || distance(r, base) <= 2)));
  if (battle) return move(t, battle);

  // 先保据点，再替侦察守住书架或核心；有了塔就能腾出人手。
  const needsWork = (r: Room) => r.tower ? r.tower < 100 && t.materials >= 2 : t.materials >= 20;
  if (needsWork(base)) return maintain(t, base);
  const sites = rooms.filter(r => r.owner === t.id && r.kind !== 'base' && needsWork(r));
  const site = nearest(here, sites.filter(r => r.kind === 'core' || r.kind === 'shelf'))
    ?? nearest(here, sites);
  return site ? maintain(t, site) : move(t, base);
}
