import type { ShelfInfo } from "./shelf";

// A standalone main.ts for just the displayed step. Keep asking until the
// authority walks the reader to the actual shelf. Never replay a production
// run just because an older receipt has scrolled out of the personal view.
export function example({ id, page, recipe, tick }: ShelfInfo, actor: string) {
  const step = !page ? "查阅" : !recipe ? "鉴定" : "调用";
  const guard = page
    ? `if (!page || page.key !== ${JSON.stringify(page.key)} ||
      page.expiresAtTick !== ${page.expiresAtTick} || ctx.tick >= page.expiresAtTick) return idle;`
    : "if (page) return idle;";
  const action = recipe
    ? `if (!page.recipe || ctx.memory.pageDone === page.key) return idle;
  const done = pages.receipts.some(r => r.actorId === actorId &&
    r.shelfId === shelfId && r.action === 'invokePage' && r.tick >= ${tick});
  if (done) {
    return { intents: [], memoryPatch: { set: { pageDone: page.key } } };
  }
  if (reader.cargo < page.recipe.cargo) return idle;
  return { intents: [], invokePage: { actorId, shelfId, key: page.key } };`
    : `${page ? "if (page.recipe || reader.cargo < shelf.experimentCost) return idle;\n  " : ""}return { intents: [{ type: '${page ? "identifyShelf" : "scanShelf"}', actorId, shelfId, priority: 60 }] };`;
  return {
    step,
    code: `import type { RuleContext, RuleDecisionResult, ActionIntentDraft, ShelfIntentDraft } from '@skyscraper/arena-script-sdk';

// 独立示例只演示${step}。发布前先备份现有规则；其他队员不下令。
export function decide(ctx: RuleContext): RuleDecisionResult<ActionIntentDraft | ShelfIntentDraft> {
  const idle = { intents: [] };
  const actorId = ${JSON.stringify(actor)};
  const shelfId = ${JSON.stringify(id)};
  const reader = ctx.squad.actors.find(a => a.id === actorId);
  const pages = ctx.world.pages;
  const shelf = pages?.shelves.find(s => s.shelfId === shelfId);
  if (!pages || !shelf || !reader?.hp || reader.roomId !== shelf.roomId) return idle;
  const page = shelf.candidate;
  ${guard}
  ${action}
}`,
  };
}
