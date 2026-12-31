import type { Report } from "./score";

export type Settlement = Pick<
  Report,
  "score" | "rank" | "breakdown" | "playerId"
> & {
  seasonId: string;
  throughTick: number;
  state: "pending" | "claimed" | "blocked";
  receiptId: string;
  evidenceId: string;
  currentEvidenceId?: string;
  claimedAt: number | null;
  settlementVersion: number;
};

const failure: Record<number, string> = {
  400: "请核对完整场次编号。",
  401: "请先登录官服账号，再查询本人凭据。",
  403: "请从官服页面查询本人凭据。",
  404: "未找到本账号在该场的成绩，请核对账号和场次编号。",
  409: "本场尚未完成结算，请稍后再查。",
  412: "当前官服账号与待领取席位不符，请重新查询。",
  503: "本场服务暂不可用，请稍后用同一场次编号重新查询。",
};

// Only the gateway identifies the account. The POST body is a precondition,
// never a choice of account. A legacy authority rejects it; never retry empty.
async function requestSettlement(
  id: string,
  claim?: { expectedPlayerId: string },
): Promise<Settlement> {
  if (!/^(official|short|test)-(?:\d+-)?\d+$/.test(id))
    throw Error(failure[400]);
  const retry = claim
    ? "未能确认领取结果，请重新查询本场凭据。"
    : "未能读取本场凭据，请重新查询。";
  const res = await fetch(`/api/seasons/${id}/settlement`, {
    method: claim ? "POST" : "GET",
    ...(claim && {
      headers: { "Content-Type": "application/json" },
      body: JSON.stringify(claim),
    }),
    credentials: "same-origin",
    redirect: "error",
    cache: "no-store",
    signal: AbortSignal.timeout(30000),
  }).catch(() => {
    throw Error(retry);
  });
  if (claim && res.status === 400)
    throw Error("本场服务不支持校验领取席位，暂不能领取。");
  if (!res.ok) throw Error(failure[res.status] ?? retry);
  const data: Settlement = await res.json().catch(() => {
    throw Error(retry);
  });
  if (
    data?.seasonId !== id ||
    ![data.playerId, data.receiptId, data.evidenceId].every(
      (value) => typeof value === "string" && value.trim(),
    ) ||
    !data.breakdown ||
    !["pending", "claimed", "blocked"].includes(data.state)
  )
    throw Error(retry);
  return data;
}

export async function readSettlement(id: string, expectedPlayer?: string) {
  const data = await requestSettlement(id);
  if (expectedPlayer !== undefined && data.playerId !== expectedPlayer)
    throw Error("当前官服账号与此席位不符，请切换账号后重新查询。");
  return data;
}

export async function claimSettlement(shown: Settlement) {
  const { seasonId, playerId, receiptId, evidenceId } = shown;
  const changed = "凭据或领取状态已变化，请重新查询。";
  if (shown.state !== "pending" || !playerId) throw Error(changed);
  const matches = (data: Settlement) =>
    data.playerId === playerId &&
    data.receiptId === receiptId &&
    data.evidenceId === evidenceId;
  const fresh = await readSettlement(seasonId, playerId);
  if (fresh.state !== "pending" || !matches(fresh)) throw Error(changed);
  // A session switch after the GET must still fail before the authority writes.
  const result = await requestSettlement(seasonId, {
    expectedPlayerId: playerId,
  });
  if (!matches(result) || result.state === "pending") throw Error(changed);
  return result;
}
