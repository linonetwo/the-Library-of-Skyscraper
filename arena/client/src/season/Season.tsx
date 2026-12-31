import { useEffect, useState } from "react";
import {
  BookOpen,
  Compass,
  ChevronLeft,
  Code2,
  Gem,
  Package,
  Shield,
  ScrollText,
  Swords,
  Trophy,
  X,
} from "lucide-react";
import {
  activity,
  actorName,
  coordinates,
  endpoint,
  expire,
  kinds,
  phases,
  presets,
  remember,
  request,
  RequestError,
  saved,
  seasonDate as date,
  techNames,
  type Directory,
  type Seat,
  type State,
  type Plan,
  type Project,
  type Rollback,
} from "./api";
import { seatText } from "./seatLabels";
import { Board } from "./Map";
import { PveNotice } from "./PveNotice";
import { isPveGuard, pveText } from "./pve";
import { Assignments } from "./duties/Assignments";
import { TaskQueue } from "./tasks/TaskQueue";
import { Editor } from "./Editor";
import { CopyInvite } from "./Invite";
import { ReportScroll } from "./reports/ReportScroll";
import { english } from "./language";
import { JoinList } from "./JoinList";
import { ArchiveList, ArchiveReport } from "./reports/Archive";
import { ReceiptSearch } from "./reports/Receipt";
import { BattleReport, type ReportTab } from "./reports/BattleReport";
import { ObjectiveHUD } from "./reports/ObjectiveHUD";
import { Research } from "./Research";
import "./season.css";
import "./reports/objectives.css";

type Panel =
  | "plan"
  | "duties"
  | "tasks"
  | "rank"
  | "events"
  | "code"
  | "escort"
  | "research"
  | null;
function Battle({
  seat,
  leave,
}: {
  seat: Seat;
  leave: (reason?: "expired" | "archive") => void;
}) {
  const [state, setState] = useState<State>();
  const [offline, setOffline] = useState("");
  const [busy, setBusy] = useState(false);
  const [panel, setPanel] = useState<Panel>(null);
  const sheet = panel === "escort" ? "code" : panel;
  const [reportTab, setReportTab] = useState<ReportTab>("事件");
  const [target, setTarget] = useState<string | null>(null);
  const [preset, setPreset] = useState<Plan["preset"]>("gather");
  const [receipt, setReceipt] = useState("");
  const [admission, setAdmission] = useState("");
  useEffect(() => {
    if (panel !== "rank") return;
    let active = true;
    request<Directory>()
      .then((list) => {
        if (active)
          setAdmission(
            list.seasons.find((s) => s.id === seat.seasonId)?.reason ?? "",
          );
      })
      .catch(() => {
        if (active) setAdmission("");
      });
    return () => {
      active = false;
    };
  }, [panel, seat, state?.season.players, state?.season.phase]);
  const base = endpoint(seat.seasonId);
  const settled = state?.season.phase === "settled";
  useEffect(() => {
    if (busy || settled) return;
    let active = true,
      timer: number;
    async function poll() {
      let delay = 5;
      try {
        const next = await request<State>(base + "/state", seat);
        if (!active) return;
        setState(next);
        setOffline("");
        delay = next.season.tickSeconds;
      } catch (e) {
        if (!active) return;
        if (e instanceof RequestError && e.status === 401)
          return leave("expired");
        if (e instanceof RequestError && e.status === 404)
          return leave("archive");
        setOffline(`${(e as Error).message} · 正在重连`);
      }
      timer = window.setTimeout(poll, Math.max(0.25, delay) * 1000);
    }
    void poll();
    return () => {
      active = false;
      clearTimeout(timer);
    };
  }, [busy, settled, base, seat, leave]);
  async function submit(data: Plan | Project | Rollback) {
    setBusy(true);
    setReceipt("");
    try {
      const rollback = "sourceHash" in data;
      const code = "files" in data || rollback;
      const next = await request<State>(
        base + (rollback ? "/scripts/rollback" : code ? "/scripts" : "/plan"),
        seat,
        data,
      );
      setState(next);
      setReceipt(
        code
          ? `${rollback ? "回滚成功，下一拍生效" : "发布成功"} · 第 ${next.script?.publishedAtTick} 刻 · ${next.script?.sourceHash.slice(0, 12)}`
          : panel === "research"
            ? `第 ${next.season.tick} 刻 · ${next.player.plan.study ? "已安排研读" + techNames[next.player.plan.study] : "已停止研读"}`
            : `第 ${next.season.tick} 刻 · 已启用${presets[next.player.plan.preset]} · ${coordinates(next.player.plan.target ?? "自动选点")}`,
      );
      return true;
    } catch (e) {
      if (e instanceof RequestError && e.status === 401) leave("expired");
      setReceipt(
        e instanceof RequestError
          ? `提交失败 · ${e.message}`
          : (e as Error).message,
      );
      return false;
    } finally {
      setBusy(false);
    }
  }
  const back = (
    <button disabled={busy} onClick={() => leave()}>
      <ChevronLeft />
      赛季
    </button>
  );
  if (!state)
    return (
      <div className="sc-gate">
        {back}
        {offline || "正在恢复战况…"}
      </div>
    );
  const { player, season, actors, script, rooms } = state;
  const text = pveText();
  const room = rooms.find((r) => r.id === target);
  const squad = actors.filter((a) => a.owner === player.id);
  const study = player.plan.study;
  const bots = new Map(state.standings.map((s) => [s.id, s.bot]));
  const teamLabel = (id: string) => seatText.team(id, bots.get(id));
  function show(next: Panel, id = player.plan.target) {
    setPanel(next);
    setTarget(id);
    setPreset(player.plan.preset);
    setReceipt("");
  }
  return (
    <>
      <Board
        state={state}
        selected={panel === "plan" || panel === "duties" ? room : undefined}
        onSelect={(r) => {
          if (busy || sheet === "code") return;
          if (panel === "duties") setTarget(r.id);
          else show("plan", r.id);
        }}
      />
      <header>
        {back}
        <div>
          <strong>
            {date(season.opensAt)} · {phases[season.phase]}
          </strong>
          <small>
            第 {season.tick} 刻　{date(season.endsAt)} 结算
          </small>
        </div>
        <ObjectiveHUD
          state={state}
          busy={busy}
          open={() => {
            setReportTab("阶段分项");
            show("events");
          }}
        />
        <span>
          <Package aria-hidden />
          <i>材料</i> <b>{player.materials}</b>
        </span>
        <span>
          <Gem aria-hidden />
          <i>积分</i> <b>{player.score}</b>
        </span>
        {state.economy && (
          <button
            className="sc-research"
            onClick={() => show("research")}
            disabled={busy}
          >
            <BookOpen />
            研究
            {study &&
              !script &&
              ` · ${techNames[study]}${state.economy.tech[study]}`}
          </button>
        )}
        <button onClick={() => show("rank")} disabled={busy}>
          {season.bots != null && (
            <small className="sc-players" title={seatText.note}>
              {seatText.counts(season)}
            </small>
          )}
          <Trophy />#
          {state.standings.find((s) => s.id === player.id)?.rank ?? "—"}
        </button>
      </header>
      {(offline || script?.lastError) && (
        <div className="sc-alert" role="alert">
          {offline || script?.lastError}
        </div>
      )}
      <div className="sc-squad">
        <strong>
          <i className="sc-portrait" aria-hidden />
          我的小队 · {player.id}
        </strong>
        {squad.map((a) => (
          <button
            key={a.id}
            disabled={busy}
            onClick={() => show("plan", a.roomId)}
          >
            <span>
              <b>{actorName(a)}</b> {activity[a.state] ?? a.state}
              <meter aria-label="生命" min="0" max="100" value={a.hp} />
            </span>
            <small>
              携带 {a.cargo}/{a.cargoCapacity ?? 10}
            </small>
          </button>
        ))}
      </div>
      <footer>
        <button
          disabled={busy}
          onClick={() => {
            setReportTab("事件");
            show("events");
          }}
        >
          <ScrollText />
          {english ? "Report" : "战报"}
        </button>
        <button disabled={busy} onClick={() => show("plan")}>
          <Swords />
          {script
            ? "脚本运行中"
            : `${presets[player.plan.preset]} · ${coordinates(player.plan.target ?? "自动")}`}
        </button>
        <button disabled={busy} onClick={() => show("code")}>
          <Code2 />
          规则
        </button>
      </footer>
      {sheet && (
        <section className={`sc-sheet ${sheet}`}>
          <div className="sc-row">
            <h2>
              {
                {
                  plan: room
                    ? `${kinds[room.kind]} (${room.q}, ${room.r})`
                    : "小队策略",
                  events: english ? (
                    <>
                      <span className="sr-long">Report</span>
                      <span className="sr-short">Log</span>
                    </>
                  ) : (
                    "战报"
                  ),
                  duties: "小队分工",
                  tasks: "任务队列",
                  rank: english ? "Standings" : "赛季排行",
                  research: "科技研究",
                  code: "规则编辑",
                }[sheet]
              }
            </h2>
            <button
              aria-label={
                english && (panel === "events" || panel === "rank")
                  ? "Close"
                  : "关闭"
              }
              disabled={busy}
              onClick={() => show(null)}
            >
              <X />
            </button>
          </div>
          {panel === "events" && (
            <BattleReport
              seat={seat}
              state={state}
              tab={reportTab}
              setTab={setReportTab}
            />
          )}
          {panel === "research" && state.economy && (
            <Research
              economy={state.economy}
              active={study}
              script={!!script}
              cargo={squad.find((a) => a.role === "scout")?.cargo ?? 0}
              disabled={busy || settled}
              order={(study) => submit({ ...player.plan, study })}
            />
          )}
          {panel === "rank" && (
            <ReportScroll label={english ? "Standings" : "赛季排行"}>
              {season.bots != null && (
                <>
                  <strong>{seatText.counts(season)}</strong>
                  <p>{seatText.note}</p>
                </>
              )}
              {!settled && <CopyInvite id={seat.seasonId} />}
              {admission && <p>{admission}</p>}
              {state.standings.map((s) => (
                <p className="sc-row" key={s.id}>
                  <span>
                    #{s.rank}　{teamLabel(s.id)}
                    {s.id === player.id && seatText.self}
                  </span>
                  <b>{s.score}</b>
                </p>
              ))}
            </ReportScroll>
          )}
          {sheet === "code" && (
            <Editor
              startEscort={panel === "escort"}
              seat={seat}
              tasksEnabled={!!state.tasks}
              actors={squad}
              script={script}
              disabled={busy}
              settled={settled}
              publish={submit}
              clearReceipt={() => setReceipt("")}
            />
          )}
          {panel === "duties" && (
            <Assignments
              key={script?.sourceHash}
              seat={seat}
              squad={squad}
              script={script}
              room={room}
              phase={season.phase}
              busy={busy}
              publish={submit}
              clearReceipt={() => setReceipt("")}
            />
          )}
          {panel === "tasks" && (
            <TaskQueue
              state={state}
              locate={(id) => show("plan", id)}
              example={() => show("code")}
            />
          )}
          {panel === "plan" && (
            <>
              {room && (
                <PveNotice
                  room={room}
                  state={state}
                  disabled={busy || settled}
                  escort={() => show("escort")}
                  avoid={(next) => {
                    setTarget(next.id);
                    setPreset("gather");
                    setReceipt("");
                  }}
                />
              )}
              <div className="sc-plan-details" key={target}>
                <div className={state.tasks ? "sp-actions" : "sq-legacy"}>
                  <button
                    className="sd-entry"
                    disabled={busy}
                    onClick={() => show("duties", target)}
                  >
                    <Swords /> 小队分工{" "}
                    {!state.tasks && <small>逐人安排策略</small>}
                  </button>
                  {state.tasks && (
                    <button disabled={busy} onClick={() => show("tasks")}>
                      任务队列 · {state.tasks.items.length}
                    </button>
                  )}
                </div>
                {room && (
                  <>
                    <p className="sc-row">
                      <span>
                        {room.owner === player.id
                          ? "己方"
                          : room.owner
                            ? teamLabel(room.owner)
                            : "无主"}
                      </span>
                      <span>材料 {room.resources}</span>
                      <span>防御塔 {room.tower}/100</span>
                    </p>
                    {actors
                      .filter((a) => a.roomId === room.id && !isPveGuard(a))
                      .map((a) => (
                        <p key={a.id} className="sc-member">
                          {a.role === "guard" ? (
                            <Shield />
                          ) : a.role === "scout" ? (
                            <Compass />
                          ) : (
                            <Package />
                          )}
                          <b>
                            {a.owner === player.id
                              ? seatText.own
                              : teamLabel(a.owner)}{" "}
                            · {actorName(a)}
                          </b>
                          <span>{activity[a.state] ?? a.state}</span>
                          <span>生命 {a.hp}</span>
                          <span>携带 {a.cargo}</span>
                        </p>
                      ))}
                  </>
                )}
              </div>
              <div className="sc-row sc-plan-summary">
                <span>
                  {text.plan} ·{" "}
                  {coordinates(target ?? (text.en ? "Auto" : "自动"))}
                  {script && <strong> · {text.stop}</strong>}
                </span>
                <button
                  disabled={busy || !target}
                  onClick={() => setTarget(null)}
                >
                  {text.auto}
                </button>
              </div>
              <div className="sc-row sc-plan-order">
                {(Object.keys(presets) as Plan["preset"][]).map((k) => (
                  <button
                    key={k}
                    disabled={busy}
                    aria-pressed={preset === k}
                    onClick={() => setPreset(k)}
                  >
                    {(text.presets ?? presets)[k]}
                  </button>
                ))}
                <button
                  className="sc-gold"
                  disabled={busy || settled || (!!target && !room)}
                  onClick={() => submit({ preset, target, study })}
                >
                  {settled
                    ? text.en
                      ? "Ended"
                      : "已结算"
                    : busy
                      ? text.en
                        ? "Sending…"
                        : "下令中…"
                      : text.order}
                </button>
              </div>
            </>
          )}
          {receipt && <p role="status">{receipt}</p>}
        </section>
      )}
    </>
  );
}
export default function Season() {
  const [invite, setInvite] = useState(() =>
    new URLSearchParams(location.search).get("seasonId"),
  );
  const [seat, setSeat] = useState(() => (invite === null ? saved() : null));
  const [archive, setArchive] = useState<Seat | null>(null);
  const [error, setError] = useState("");
  const [list, setList] = useState<Directory>();
  const [joining, setJoining] = useState(false);
  useEffect(() => {
    if (seat || archive) return;
    let active = true;
    const refresh = () =>
      request<Directory>()
        .then((d) => {
          if (active) setList(d);
        })
        .catch((e) => {
          if (active) setError(e.message);
        });
    void refresh();
    const timer = setInterval(refresh, 20000);
    return () => {
      active = false;
      clearInterval(timer);
    };
  }, [seat, archive]);
  function clearInvite() {
    if (invite === null) return;
    history.replaceState(null, "", "/?view=season");
    setInvite(null);
    setError("");
  }
  async function join(id: string, resume: Seat | null) {
    setJoining(true);
    setError("");
    try {
      const next =
        resume ?? saved(id) ?? (await request<Seat>(endpoint(id) + "/join"));
      remember(next);
      clearInvite();
      setSeat(next);
    } catch (e) {
      setError((e as Error).message);
    } finally {
      setJoining(false);
    }
  }
  return (
    <div className="sc">
      {archive ? (
        <ArchiveReport seat={archive} back={() => setArchive(null)} />
      ) : seat ? (
        <Battle
          seat={seat}
          leave={(reason) => {
            if (reason === "archive") setArchive(seat);
            if (reason === "expired") {
              expire(seat);
              setError("席位授权已失效，请重新加入。");
            }
            remember(null);
            setSeat(null);
            setList(undefined);
          }}
        />
      ) : (
        <div className="sc-gate">
          <a href="/">
            <ChevronLeft />
            竞技场
          </a>
          <BookOpen size={44} />
          <small>通天书苑：竞技场</small>
          <h1>持续多人赛季</h1>
          {list?.seasons.some((s) => s.bots != null) && <small>{seatText.note}</small>}
          <p>
            {invite === null
              ? "离线后小队仍按规则行动。席位保存在此浏览器。"
              : "受邀战区 · 请确认场次后手动加入。"}
          </p>
          {list?.joinMode === "edge" && (
            <ReceiptSearch key={invite} invite={invite} />
          )}
          {invite === null && list && !joining && (
            <ArchiveList list={list} open={setArchive} />
          )}
          {list && (
            <JoinList
              list={list}
              joining={joining}
              join={join}
              invite={invite}
              archive={setArchive}
            />
          )}
          {!list && !error && "正在查找战区…"}
          {invite !== null ? (
            <button disabled={joining} onClick={clearInvite}>
              查看全部战区
            </button>
          ) : (
            list?.nextOpen && <p>下场开放 · {date(list.nextOpen)}</p>
          )}
          {error && (
            <p role="alert">
              {error} <button onClick={() => location.reload()}>刷新</button>
            </p>
          )}
        </div>
      )}
    </div>
  );
}
