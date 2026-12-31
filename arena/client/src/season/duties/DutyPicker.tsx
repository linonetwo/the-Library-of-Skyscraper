import { Compass, Package, Shield } from "lucide-react";
import { roleNames } from "../../roleTerms";
import { coordinates, kinds, presets, type Room } from "../api";
import { defaults, roles, type Duties } from "./template";

const icons = { gatherer: Package, guard: Shield, scout: Compass };

export function DutyPicker({
  jobs,
  changed,
  busy,
  room,
  conflict,
  edit,
}: {
  jobs: Duties;
  changed: boolean;
  busy: boolean;
  room?: Room;
  conflict: boolean;
  edit: (next: Duties) => void;
}) {
  const expand = roles.some((role) => jobs[role] === "expand");
  const eligible = room && room.kind !== "base" && (room.kind !== "core" || conflict);
  return (
    <>
      <div className="sc-row">
        <b>{changed ? "草稿" : "已发布"}</b>
        <button disabled={busy} onClick={() => edit(defaults)}>
          默认分工
        </button>
        <button
          disabled={busy}
          onClick={() => edit({ ...defaults, guard: "gather", scout: "gather" })}
        >
          全队采集
        </button>
      </div>
      {roles.map((role) => {
        const Icon = icons[role];
        return (
          <div className="sc-row sd-role" key={role} role="group" aria-label={roleNames[role]}>
            <b>
              <Icon />
              {roleNames[role]}
            </b>
            {(["gather", "defend", "expand"] as const).map((job) => (
              <button
                key={job}
                disabled={busy}
                aria-pressed={jobs[role] === job}
                onClick={() => edit({ ...jobs, [role]: job })}
              >
                {presets[job]}
              </button>
            ))}
          </div>
        );
      })}
      {expand && (
        <div className="sc-row">
          <span>扩张 · {coordinates(jobs.target ?? "自动")}</span>
          {jobs.target && (
            <button disabled={busy} onClick={() => edit({ ...jobs, target: null })}>
              恢复自动
            </button>
          )}
          {room && room.id !== jobs.target && (
            <button disabled={busy || !eligible} onClick={() => edit({ ...jobs, target: room.id })}>
              {eligible ? `指定${kinds[room.kind]} ${coordinates(room.id)}` : "不可占领"}
            </button>
          )}
        </div>
      )}
      <small>采集运回材料，防守驻守据点。扩张优先附近书架，也可点地图指定房间留守。</small>
    </>
  );
}
