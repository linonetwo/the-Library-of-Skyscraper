import { useEffect, useState } from "react";
import { request, type Directory, type Seat } from "../api";
import {
  ClaimChanged,
  claimSettlement,
  readSettlement,
  type Settlement,
} from "./settlement";

const labels = { pending: "待领取", claimed: "已领取", blocked: "待复核" };

function Proof({ data }: { data: Settlement }) {
  const { state, breakdown, claimedAt } = data;
  return (
    <>
      <div className="sr-heading">
        <strong>
          {state === "blocked" && "原成绩 · "}第 {data.rank} 名 · {data.score}{" "}
          分
        </strong>
        <b>{labels[state]}</b>
      </div>
      <small>
        {data.seasonId} · {data.playerId} · 第 {data.throughTick} 拍
      </small>
      <div className="sr-points">
        <span>交付 {breakdown.deliveries}</span>
        <span>控制 {breakdown.control}</span>
        <span>战斗 {breakdown.combat}</span>
        {breakdown.objective != null && <span>目标 {breakdown.objective}</span>}
      </div>
      {state === "blocked" && (
        <p className="sr-blocked">
          结算依据已变化。原凭据保留，待复核，不能重复领取。
        </p>
      )}
      {claimedAt != null && (
        <small>
          首次领取 · {new Date(claimedAt * 1000).toLocaleString("zh-CN")}
        </small>
      )}
      <details>
        <summary>凭据编号与结算依据 · 版本 {data.settlementVersion}</summary>
        <small>凭据编号</small>
        <code>{data.receiptId}</code>
        <small>{state === "blocked" && "原"}结算依据</small>
        <code>{data.evidenceId}</code>
        {data.currentEvidenceId && (
          <>
            <small>当前结算依据</small>
            <code>{data.currentEvidenceId}</code>
          </>
        )}
      </details>
    </>
  );
}

function Lookup({ seat, initial }: { seat?: Seat; initial?: string }) {
  const [id, setId] = useState(seat?.seasonId ?? initial ?? "");
  const [data, setData] = useState<Settlement>();
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState<Error>();

  async function run(shown?: Settlement) {
    if (busy) return;
    setBusy(true);
    setError(undefined);
    setData(undefined);
    try {
      setData(
        shown
          ? await claimSettlement(shown)
          : await readSettlement(id.trim(), seat?.playerId),
      );
    } catch (e) {
      setError(e as Error);
    } finally {
      setBusy(false);
    }
  }
  return (
    <div className="sr-card sr-proof" aria-busy={busy}>
      <form
        onSubmit={(e) => {
          e.preventDefault();
          void run();
        }}
      >
        {seat ? (
          <small>{seat.seasonId}</small>
        ) : (
          <input
            aria-label="完整场次编号"
            placeholder="完整场次编号（含分区）"
            autoCapitalize="none"
            spellCheck={false}
            value={id}
            disabled={busy}
            onChange={(e) => {
              setId(e.target.value);
              setData(undefined);
              setError(undefined);
            }}
          />
        )}
        <button disabled={busy || !id.trim()}>
          {busy ? "请稍候…" : seat ? "查询本人凭据" : "查询"}
        </button>
      </form>
      {error && (
        <p role="alert">
          {error instanceof ClaimChanged && <b>{labels.pending}</b>}{" "}
          {error.message}
        </p>
      )}
      {data && <Proof data={data} />}
      {data?.state === "pending" && (
        <>
          <small>
            确认席位 {data.playerId} 的成绩，不改变积分，不发放资产。
          </small>
          <button className="sc-gold" onClick={() => run(data)}>
            领取成绩凭据
          </button>
        </>
      )}
    </div>
  );
}

export function ReceiptSearch({ invite }: { invite: string | null }) {
  const [open, setOpen] = useState(false);
  return (
    <details
      className="sr-archives"
      onToggle={(e) => setOpen(e.currentTarget.open)}
    >
      <summary>查询本人赛后凭据</summary>
      {open && <Lookup initial={invite ?? undefined} />}
    </details>
  );
}

export function SeatReceipt({ seat }: { seat: Seat }) {
  // A restored seat can go straight to a report without visiting the directory.
  const [official, setOfficial] = useState(false);
  useEffect(() => {
    let active = true;
    request<Directory>()
      .then((list) => {
        if (active) setOfficial(list.joinMode === "edge");
      })
      .catch(() => {});
    return () => {
      active = false;
    };
  }, []);
  return official ? <Lookup key={seat.seasonId} seat={seat} /> : null;
}
