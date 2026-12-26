export const roleTerms = {
  zh: { scout: "侦察", gatherer: "采集", guard: "防守" },
  en: { scout: "Scout", gatherer: "Gatherer", guard: "Guard" },
  ja: { scout: "偵察", gatherer: "採集", guard: "防衛" },
} as const;

export const roleNames = roleTerms.zh;
type Role = keyof typeof roleNames;

// IDs and previously accepted inputs must survive display copy changes.
const inputs = new Map<string, Role>([
  ["scout", "scout"], ["巡书使", "scout"],
  ["gatherer", "gatherer"], ["采撷师", "gatherer"],
  ["guard", "guard"], ["守卷人", "guard"],
]);
for (const labels of Object.values(roleTerms)) {
  for (const role of Object.keys(roleNames) as Role[]) inputs.set(labels[role], role);
}

export function parseRole(input: string): Role {
  const role = inputs.get(input.trim());
  if (!role) throw new Error("无法识别角色，请使用 scout、gatherer 或 guard");
  return role;
}
