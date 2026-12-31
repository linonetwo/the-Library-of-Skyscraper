import type {RuleContext, FolioBoltRuleDecisionResult, ChantInput, FolioBoltChantApi}
  from '@skyscraper/arena-script-sdk';
export function decide(ctx:RuleContext): FolioBoltRuleDecisionResult {
  const b=ctx.world.folioBolt, p=b?.targets[0], f=ctx.player.ink, n=ctx.tick+1;
  if (!b?.known || !p || !f || f.energy<2 || n<f.busyUntil || n<b.readyTick)
    return {intents:[]};
  return {intents:[{type:'cast',skillId:'folio-bolt',actorId:b.actorId,targetId:p.id,priority:5}]};
}
export function chantFolioBolt(input:ChantInput, api:FolioBoltChantApi):void {
  const seen=api.observe();
  if (seen.id===input.targetId) api.decorator(api.pipeline(seen));
}
