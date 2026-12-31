import {
  coordinates,
  techNames,
  type Plan,
  type Season,
  type Tech,
} from "../api";

type Snapshot = {
  hallPosition?: { x: number; y: number; z: number };
  hp: number;
  roomId: string;
  cargo: number;
  state: string;
  reviveAt: number | null;
};
type Intent = {
  type: string;
  target?: string;
  roomId?: string;
  buildingId?: string;
  targetId?: string;
  tech?: Tech;
};
export type Decision = {
  actorId: string;
  intent: Intent | null;
  priority: number | null;
  before: Snapshot;
  hpAfterCombat: number;
  after: Snapshot;
  blockedReason: string | null;
};
export type Frame = {
  tick: number;
  taskChanges?: { upserted: number; removed: number; blocked: number };
  phase: Season["phase"];
  settled: boolean;
  source:
    | { kind: "script"; sourceHash: string; publishedAtTick: number }
    | { kind: "preset"; plan: Plan };
  failure: string | null;
  scoreBefore: number;
  scoreAfter: number;
  scoreDelta: number;
  actors: Decision[];
};
export type Page = {
  seasonId: string;
  playerId: string;
  nextBeforeTick: number | null;
  gaps: { fromTick: number | null; toTick: number }[];
  frames: Frame[];
};
const actions: Record<string, string> = {
  run: "奔跑",
  jump: "跳跃",
  capture: "占领",
  cast: "施法",
  move: "移动",
  climb: "厅内移动",
  claim: "占领",
  gather: "采集",
  deliver: "交付",
  build: "建塔",
  attack: "攻击",
  repair: "修复",
  loadForStudy: "装载研读材料",
  study: "研读",
  wait: "待命",
};
const landings: Record<string, string> = {
  ground: "底层集合点",
  bridge: "二层中桥",
  upper: "三层回廊",
};
export function action(intent: Intent | null) {
  if (!intent) return "未接单";
  const { type, tech, roomId, buildingId, targetId } = intent;
  return [
    actions[type] ?? type,
    intent.target && landings[intent.target],
    tech && techNames[tech],
    coordinates(roomId ?? buildingId ?? targetId ?? ""),
  ]
    .filter(Boolean)
    .join(" ");
}
export const reasons: Record<string, string> = {
  downed: "拍前已倒地",
  downedInCombat: "本拍被击倒",
  invalidTarget: "目标无效",
  outOfRange: "超出攻击范围",
  baseProtected: "据点受保护",
  cover: "弹道被遮挡",
  notAtTarget: "未到目标房间",
  noResources: "材料已采完",
  cargoFull: "携带已满",
  emptyCargo: "未携带材料",
  notAtHome: "不在据点",
  claimLocked: "尚不能占领",
  contested: "敌方在场",
  notControlled: "尚未控制此处",
  towerExists: "已有防御塔",
  noDamagedTower: "没有受损的防御塔",
  materials: "材料不足",
  notAtShelf: "未到研读地点",
  maxLevel: "已满级",
  cargo: "携带材料不足",
  supplies: "补给不足",
  compute: "算力不足",
  memeFlow: "模因流量不足",
};
