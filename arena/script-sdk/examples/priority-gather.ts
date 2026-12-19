import type {
  CustomModuleInput, CustomModuleResult, RuleContext, RuleDecisionResult,
} from '@skyscraper/arena-script-sdk';
import { bindBehavior, decideByPriority } from './behavior.ts';

// Same parameter and exit contract as the editor's 巡库采撷 module.
interface Harvest {
  limit: number;
  resourceRoom: { readonly type: 'room'; readonly roomId: string };
}

function harvest({ actor, params, world }: CustomModuleInput<Harvest>): CustomModuleResult<'bagFull'> {
  if (actor.travel) return { type: 'hold', reason: '等待实际抵达' };
  if (actor.cargo >= Math.min(params.limit, actor.cargoCapacity)) {
    return { type: 'exit', key: 'bagFull', reason: '已到返仓货量' };
  }
  const { roomId } = params.resourceRoom;
  const room = world.rooms.find(r => r.id === roomId);
  if (room?.kind !== 'resource' || room.resources <= 0) {
    return { type: 'fallback', reason: '采集点不可用' };
  }
  return actor.roomId === roomId
    ? { type: 'action', intent: { type: 'gather' }, reason: '继续采集' }
    : { type: 'action', intent: { type: 'move', roomId }, reason: '前往采集点' };
}

function haul({ actor, world }: CustomModuleInput<unknown>): CustomModuleResult<never> {
  const base = world.rooms.find(r => r.kind === 'base');
  if (!base || !actor.cargo || actor.travel) return { type: 'hold', reason: '等待返仓条件' };
  return actor.roomId === base.id
    ? { type: 'action', intent: { type: 'deliver' }, reason: '卸货' }
    : { type: 'action', intent: { type: 'move', roomId: base.id }, reason: '携货返仓' };
}

const behaviors = [
  bindBehavior(harvest, {
    moduleId: 'paper', priority: 60, roleFilter: ['gatherer'],
    config: { limit: 8, resourceRoom: { type: 'room', roomId: 'room-1' } },
  }),
  bindBehavior(harvest, {
    moduleId: 'ink', priority: 60, roleFilter: ['scout'],
    config: { limit: 4, resourceRoom: { type: 'room', roomId: 'room-4' } },
  }),
  bindBehavior(haul, { moduleId: 'haul', priority: 40, config: {} }),
];

export function decide(ctx: RuleContext): RuleDecisionResult {
  return decideByPriority(ctx, behaviors);
}
