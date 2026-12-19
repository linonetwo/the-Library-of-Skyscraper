import type {
  ActionIntentDraft, ActorScriptView, CustomModuleInput, CustomModuleResult,
  MemoryValue, RuleContext, RuleDecisionResult,
} from '@skyscraper/arena-script-sdk';

interface Binding {
  readonly moduleId: string;
  readonly priority: number;
  readonly enabled?: boolean;
  readonly roleFilter?: readonly ActorScriptView['role'][];
}

type Input = Omit<CustomModuleInput<unknown>, 'params'>;
interface Behavior extends Binding {
  decide(input: Input): CustomModuleResult<string>;
}

/** Bind an authored module body once per instance, keeping its parameter types. */
export function bindBehavior<P>(
  body: (input: CustomModuleInput<P>) => CustomModuleResult<string>,
  { config, ...binding }: Binding & { config: NoInfer<P> },
): Behavior {
  return { ...binding, decide: input => body({ ...input, params: config }) };
}

/** Equal priorities keep declaration order. Unwired named exits act as fallback. */
export function decideByPriority(ctx: RuleContext, behaviors: readonly Behavior[]): RuleDecisionResult {
  const ordered = [...behaviors].sort((a, b) => b.priority - a.priority);
  if (new Set(ordered.map(b => b.moduleId)).size !== ordered.length) {
    throw new Error('Each behavior instance needs a unique moduleId');
  }
  const intents: ActionIntentDraft[] = [];
  const set: Record<string, MemoryValue> = {};
  const { tick, player, squad, world, tasks } = ctx;
  for (const actor of squad.actors) {
    if (actor.hp <= 0) continue;
    for (const behavior of ordered) {
      const { enabled, roleFilter, moduleId, priority } = behavior;
      if (enabled === false || (roleFilter && !roleFilter.includes(actor.role))) continue;
      const key = 'behavior:' + JSON.stringify([actor.id, moduleId]);
      const result = behavior.decide({
        tick, player, squad, world, tasks, actor, memory: ctx.memory[key] ?? null,
      });
      if (result.memory !== undefined) set[key] = result.memory;
      if (result.type === 'fallback' || result.type === 'exit') continue;
      if (result.type === 'action') {
        intents.push({ ...result.intent, actorId: actor.id, priority, reason: result.reason });
      }
      break; // Both action and hold take ownership of the actor this tick.
    }
  }
  intents.sort((a, b) => b.priority - a.priority
    || (a.actorId < b.actorId ? -1 : a.actorId > b.actorId ? 1 : 0));
  return {
    intents: intents.slice(0, ctx.limits.maxIntents),
    ...(Object.keys(set).length ? { memoryPatch: { set } } : {}),
  };
}
