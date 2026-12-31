type Receipt = {
  tick: number;
  roomId: string;
  action: "siege" | "claim" | "repair" | "build" | "incomeSkipped";
  reason: string;
  actorId?: string;
  ownerBefore: string | null;
  ownerAfter?: string;
  towerBefore: number;
  towerAfter: number;
  spentMaterials: number;
};

type Evidence = {
  tick: number;
  facilityReceipts?: Receipt[];
  incomeSkipsOmitted?: number;
};

function describe(r: Receipt, playerId: string) {
  const own = r.ownerBefore === playerId;
  switch (r.action) {
    case "siege":
      if (r.towerAfter > 0) return own ? "我方塔受损" : "削弱敌塔";
      return own ? "我方塔被拆，尚未失地" : "敌塔已拆，尚未接管";
    case "claim":
      if (own) return "失去控制";
      return r.ownerBefore ? "接管敌方控制点" : "取得控制";
    case "repair":
      return "修复防御塔";
    case "build":
      return "建成防御塔";
    case "incomeSkipped":
      return r.reason === "unguarded"
        ? "无塔且无人驻守，本次无收益"
        : r.reason === "contested"
          ? "仍有争夺，本次无收益"
          : "本次无收益";
    default:
      return "设施变化";
  }
}

export function hasFacilities(frame: Evidence) {
  return !!(frame.facilityReceipts?.length || frame.incomeSkipsOmitted);
}

// The selected private frame is the only evidence. Current map occupants
// cannot identify a past attacker or reveal a redacted successor.
export function ledger(frame: Evidence, playerId: string) {
  const rows = (frame.facilityReceipts ?? []).map((r) => ({
    roomId: r.roomId,
    actorId: r.actorId,
    label: describe(r, playerId),
    hp:
      r.towerBefore === r.towerAfter
        ? null
        : `塔耐久 ${r.towerBefore} → ${r.towerAfter}`,
    spent: r.spentMaterials,
  }));
  return { rows, omitted: frame.incomeSkipsOmitted ?? 0 };
}
