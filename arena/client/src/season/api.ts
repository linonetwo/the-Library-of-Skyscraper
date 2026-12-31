import { roleNames } from "../roleTerms";
import type { Objective } from "./reports/objectives";
import type { TaskQueueView } from "./tasks/queue";

export const phases = {
  opening: "开局期",
  expansion: "扩张期",
  conflict: "冲突期",
  settled: "已结算",
};
export const presets = { gather: "采集", expand: "扩张", defend: "防守" };
export const kinds = {
  base: "据点",
  resource: "材料点",
  shelf: "研读书架",
  hall: "大厅",
  core: "核心书库",
};
export const activity: Record<string, string> = {
  studying: "研读",
  moving: "行进",
  climbing: "上下楼梯",
  gathering: "采集",
  delivering: "交付",
  attacking: "攻击",
  holding: "驻守",
  sieging: "攻城",
  claiming: "占领",
  building: "建造",
  repairing: "修复",
  blocked: "受阻",
  idle: "待命",
  downed: "倒地",
};
export type Season = {
  id: string;
  opensAt: number;
  endsAt: number;
  phase: keyof typeof phases;
  tick: number;
  tickSeconds: number;
  players: number;
  bots?: number;
  capacity: number;
  admission?: "open" | "paused" | "busy" | "recovering" | "full" | "locked" | "settled";
  admissionPaused?: boolean;
  reason?: string | null;
  locksAt?: number;
};
export function joinRestriction(s: Season, now: number) {
  if (s.phase === "settled" || s.admission === "settled") return "已结束";
  if (s.players >= s.capacity || s.admission === "full") return "满员";
  if (s.opensAt > now) return "待开";
  if (s.admission === "busy") return "繁忙";
  if (s.admission === "recovering") return "恢复中";
  if (s.admission === "locked" || (s.locksAt != null && now >= s.locksAt))
    return "已锁定";
  return s.admission === "paused" || s.reason ? "暂停加入" : null;
}
export type Directory = {
  joinMode?: "edge";
  now: number;
  nextOpen?: number | null;
  seasons: Season[];
};
export type Seat = { seasonId: string; playerId: string; token: string };
export type Room = {
  id: string;
  q: number;
  r: number;
  kind: keyof typeof kinds;
  resources: number;
  owner: string | null;
  tower: number;
};
// Keep wire IDs intact for orders, including targets outside the current view.
export function coordinates(text: string) {
  return text.replace(/pcg:(-?\d+):(-?\d+)/g, "($1, $2)");
}
export function seats(s: Season) {
  return s.bots == null ? "" : `真人 ${s.players - s.bots} · AI ${s.bots}`;
}
export const techNames = {
  logistics: "物流",
  construction: "建设",
  catalog: "编目",
  combat: "战斗",
  chant: "咏唱",
};
export type Tech = keyof typeof techNames;
export type Plan = {
  preset: keyof typeof presets;
  target: string | null;
  study?: Tech | null;
};
type Cost = {
  cargo: number;
  supplies: number;
  compute: number;
  memeFlow: number;
};
export type Economy = Omit<Cost, "cargo"> & {
  tech: Record<Tech, number>;
  costs: Record<Tech, Cost | null>;
  lastStudy: {
    tech: Tech;
    tick: number;
    roomId: string;
    level: number;
    spent: Cost;
    blockedReason: string | null;
  } | null;
};
export type Project = { entry: string; files: Record<string, string> };
export type Rollback = { sourceHash: string };
export type State = {
  season: Season;
  tasks?: TaskQueueView;
  objectives?: Objective[];
  economy?: Economy;
  player: {
    id: string;
    home: string;
    materials: number;
    score: number;
    plan: Plan;
  };
  rooms: Room[];
  actors: {
    id: string;
    role?: keyof typeof roleNames;
    owner: string;
    roomId: string;
    hp: number;
    cargo: number;
    cargoCapacity?: number;
    state: string;
  }[];
  standings: { id: string; score: number; rank: number; bot?: boolean }[];
  events: { tick: number; kind: string; message: string }[];
  report?: {
    delivered: number;
    captures: number;
    defeats: number;
    controlScore: number;
  };
  script: {
    sourceHash: string;
    publishedAtTick: number;
    lastError: string | null;
  } | null;
};
export function actorName(actor: State["actors"][number]) {
  return actor.role ? (roleNames[actor.role] ?? actor.id) : actor.id;
}

export class RequestError extends Error {
  constructor(
    public status: number,
    message: string,
  ) {
    super(message);
  }
}
export async function request<T>(
  path = "",
  seat?: Seat,
  body?: Plan | Project | Rollback,
): Promise<T> {
  const write = !!body || path.endsWith("/join");
  const response = await fetch("/api/seasons" + path, {
    method: write ? "POST" : "GET",
    headers: {
      ...(seat && { Authorization: `Bearer ${seat.token}` }),
      ...(body && { "Content-Type": "application/json" }),
    },
    body: JSON.stringify(body),
    cache: "no-store",
    signal: AbortSignal.timeout(write ? 60000 : 20000),
  }).catch(() => {
    throw new Error(write ? "未收到回执，请核对当前状态" : "战区连接中断");
  });
  const result = await response.json().catch(() => {
    throw new RequestError(
      response.status,
      `战区服务未响应 (${response.status})`,
    );
  });
  if (!response.ok) {
    const diagnostic = result?.diagnostics?.[0];
    throw new RequestError(
      response.status,
      diagnostic
        ? `${diagnostic.file}:${diagnostic.line}:${diagnostic.column} · ${diagnostic.message}`
        : result?.error || `请求失败 (${response.status})`,
    );
  }
  return result;
}
export const endpoint = (id: string) => "/" + encodeURIComponent(id);
export const seasonDate = (seconds: number) =>
  new Date(seconds * 1000).toLocaleString("zh-CN", {
    month: "numeric",
    day: "numeric",
    hour: "2-digit",
    minute: "2-digit",
  });
const seatPrefix = "arena.season.seat:";
const key = (id: string) => seatPrefix + id;
const active = "arena.season.active";
export function saved(id = localStorage.getItem(active)) {
  if (!id) return null;
  try {
    const seat: Seat = JSON.parse(localStorage.getItem(key(id)) || "null");
    return seat?.token && seat.seasonId === id ? seat : null;
  } catch {
    return null;
  }
}
export function remember(seat: Seat | null) {
  if (!seat) {
    localStorage.removeItem(active);
    return;
  }
  localStorage.setItem(key(seat.seasonId), JSON.stringify(seat));
  localStorage.setItem(active, seat.seasonId);
}
export function expire(seat: Seat) {
  if (saved(seat.seasonId)?.token === seat.token)
    localStorage.removeItem(key(seat.seasonId));
}
export function archivedSeats(list: Directory) {
  const activeIds = new Set(list.seasons.map((s) => s.id));
  const result: Seat[] = [];
  for (let i = 0; i < localStorage.length; i++) {
    const name = localStorage.key(i);
    if (!name?.startsWith(seatPrefix)) continue;
    const id = name.slice(seatPrefix.length);
    if (activeIds.has(id)) continue;
    const seat = saved(id);
    if (seat) result.push(seat);
  }
  return result;
}
