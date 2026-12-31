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
  503: "本场服务暂不可用，请稍后用同一场次编号重新查询。",
};

// The gateway identifies the account on each request. Never attach a seat token.
export async function settlement(
  id: string,
  method: "GET" | "POST",
  expectedPlayer?: string,
): Promise<Settlement> {
  if (!/^(official|short|test)-(?:\d+-)?\d+$/.test(id))
    throw Error(failure[400]);
  const retry =
    method === "POST"
      ? "未能确认领取结果，请重新查询本场凭据。"
      : "未能读取本场凭据，请重新查询。";
  const res = await fetch(`/api/seasons/${id}/settlement`, {
    method,
    credentials: "same-origin",
    redirect: "error",
    cache: "no-store",
    signal: AbortSignal.timeout(30000),
  }).catch(() => {
    throw Error(retry);
  });
  if (!res.ok) throw Error(failure[res.status] ?? retry);
  const data: Settlement = await res.json().catch(() => {
    throw Error(retry);
  });
  if (
    data?.seasonId !== id ||
    !data.playerId ||
    !data.receiptId ||
    !data.breakdown ||
    !["pending", "claimed", "blocked"].includes(data.state)
  )
    throw Error(retry);
  if (expectedPlayer && data.playerId !== expectedPlayer)
    throw Error("当前官服账号与此席位不符，请切换账号后重新查询。");
  return data;
}
