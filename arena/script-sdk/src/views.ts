import type { Locomotion, MobilityEdge, Point3Milli, TravelSegment } from './mobility.ts';
import type { TacticalSnapshot, ScenarioId } from './tactics.ts';
type ReadonlyView<T> = { readonly [K in keyof T]: ReadonlyView<T[K]> };

export type EntityId = string;

/** Only the authenticated team's current season objective. Not a task patch target. */
export interface SeasonObjectiveView {
  readonly objectiveId: 'delivery' | 'shelf' | 'core';
  readonly phase: 'opening' | 'expansion' | 'conflict';
  readonly state: 'active' | 'completed';
  readonly metric: 'deliveries' | 'shelfScore' | 'coreScore';
  readonly progress: number;
  readonly progressRequired: number;
  readonly scoreValue: number;
  readonly startsAtTick: number;
  readonly expiresAtTick: number;
  readonly completedAtTick: number | null;
  readonly rewardEventId: string | null;
}

export interface PlayerScriptView {
  /** Available in seasonal matches even when no objective is configured. */
  readonly phase?: 'opening' | 'expansion' | 'conflict' | 'settled';
  /** Current short-season spell reserve and exclusive end ticks. */
  readonly ink?: {
    readonly energy: number;
    readonly maxEnergy: number;
    readonly castReadyTick: number;
    readonly busyUntil: number;
    readonly releaseTick: number | null;
  };
  readonly id: string;
  readonly name: string;
  readonly materials: number;
  readonly score: number;
  readonly objective?: SeasonObjectiveView | null;
  readonly script?: {
    readonly sourceHash: string;
    readonly entry: string;
    readonly publishedAtTick: number;
  } | null;
  readonly rule: {
    readonly preset: 'gather' | 'defend' | 'explore';
    readonly retreatHp: number;
  };
}

export interface ActorScriptView {
  readonly id: EntityId;
  readonly owner: string;
  readonly role: 'scout' | 'gatherer' | 'guard';
  readonly roomId: EntityId;
  readonly hp: number;
  readonly maxHp: number;
  readonly state: string;
  readonly cargo: number;
  readonly cargoCapacity: number;
  /** Season hall: climb edges hall:ground, hall:bridge, hall:upper. */
  readonly hallStep?: number;
  readonly hallPosition?: ReadonlyView<Point3Milli>;
  readonly hallSurface?: 'floor' | 'stair' | 'bridge';
  /** Authoritative ground tiles; arrival commits roomId only after travel finishes. */
  readonly worldPosition?: { readonly x: number; readonly y: number };
  readonly worldHeightMilli?: number;
  readonly locomotion?: ReadonlyView<Locomotion>;
  readonly travel?: { readonly segment?: number; readonly startedTick?: number; readonly segmentElapsedMicros?: number; readonly segments?: readonly ReadonlyView<TravelSegment>[]; readonly travelId: string; readonly targetRoomId: string; readonly path: readonly { readonly x: number; readonly y: number }[]; readonly distanceMilli: number; readonly totalDistanceMilli: number; readonly speedMilliPerTick: number; readonly progress: number } | null;
  readonly task?: { readonly buildingKind?: 'tower' | 'catalog' | 'warehouse' | null; readonly kind: 'gather' | 'build' | 'guard' | 'return' | 'claim'; readonly target: string; readonly stage: string; readonly blockedReason: string | null } | null;
  readonly retreating?: boolean;
  readonly actionTick?: number;
  readonly actionCue?: {readonly kind:string;readonly startedTick:number;readonly durationTicks:number;readonly targetPosition:{readonly x:number;readonly y:number}|null}|null;
  readonly appearance: {
    readonly outfit: 'scholar' | 'warden';
    readonly hair: 'ivory' | 'midnight';
    readonly weapon: boolean;
  };
}

export interface SquadScriptView {
  readonly actors: readonly ActorScriptView[];
}

export interface EnemyScriptView {
  readonly id: string;
  readonly roomId: string;
  readonly hp: number;
  readonly maxHp: number;
  readonly worldPosition: { readonly x: number; readonly y: number };
  readonly state: string;
  readonly pve?: true;
  /** Movement allowance per mille at the current foot position. */
  readonly speedMilli?: number;
}

export interface RoomScriptView {
  readonly id: EntityId;
  readonly pve?: {
    readonly trigger: 'resource_pressure' | 'research_started' | 'time';
    readonly threshold: number;
    readonly spawnAtTick?: number;
  };
  readonly q: number;
  readonly r: number;
  readonly name: string;
  readonly kind: 'base' | 'resource' | 'catalog' | 'ruins' | 'control';
  readonly resources: number;
  readonly enemyHp: number;
  readonly owner: string | null;
}

export interface BuildingScriptView {
  readonly id: EntityId;
  readonly owner: string;
  readonly roomId: EntityId;
  readonly kind: 'tower' | 'catalog' | 'warehouse' | 'core';
  readonly worldPosition?: {readonly x:number;readonly y:number};
  readonly hp?: number;
  readonly maxHp?: number;
  readonly constructionTicks?: number;
  readonly requiredTicks?: number;
}

/** Discoveries are specific to the calling team, not to the script version. */
export interface ShelfView {
  readonly tick: number;
  readonly shelfId: EntityId;
  readonly roomId: EntityId;
  readonly position: { readonly x: number; readonly y: number };
  readonly reachMilli: number;
  readonly experimentCost: number;
  /** null until this team scans. Preserve the exact original key. */
  readonly candidate: { readonly key: string; readonly effectId: string } | null;
  readonly receipt: { readonly tick: number; readonly cargoBefore: number; readonly cargoAfter: number } | null;
  /** null until identified, 0 when expired. Copies do not reset the clock. */
  readonly remainingTicks: number | null;
}

/** Short-season discoveries. The original key and expiry belong to the page. */
export interface SeasonPages {
  readonly shelves: readonly {
    readonly shelfId: EntityId;
    readonly roomId: EntityId;
    readonly edgeId: 'hall:west';
    readonly position: Point3Milli;
    readonly experimentCost: number;
    readonly candidate: {
      readonly key: string;
      readonly effectId: string;
      readonly expiresAtTick: number;
      readonly identifiedAtTick: number | null;
      readonly recipe: { readonly cargo: number; readonly compute: number; readonly supplies: number } | null;
    } | null;
  }[];
  readonly receipts: readonly {
    readonly tick: number;
    readonly actorId: EntityId;
    readonly shelfId: EntityId;
    readonly action: 'scanShelf' | 'identifyShelf' | 'invokePage';
    readonly key: string | null;
    readonly submittedKey: string | null;
    readonly recipe: { readonly cargo: number; readonly compute: number; readonly supplies: number } | null;
    readonly expiresAtTick: number | null;
    readonly blockedReason: string | null;
    readonly spent: { readonly cargo: number; readonly compute: number };
    readonly supplies: number;
  }[];
}

/** Team-visible candidates in millimeters. Cast with the id, never coordinates. */
type SpellPoint = Readonly<Point3Milli> & { readonly id: EntityId };
export type BlinkLanding = SpellPoint;
export type SlowNetAnchor = SpellPoint;
/** Visible PvE instance and observed aim point in mm, not a predicted impact. */
export type BoltTarget = SpellPoint;
interface PointSpellView {
  readonly known: boolean;
  readonly readyTick: number;
  readonly actorId: EntityId;
}
export interface BlinkView extends PointSpellView {
  readonly landings: readonly BlinkLanding[];
}
export interface SlowNetView extends PointSpellView {
  readonly anchors: readonly SlowNetAnchor[];
}
export interface FolioBoltView extends PointSpellView {
  readonly targets: readonly BoltTarget[];
}

export interface AuthorizedWorldView {
  readonly blink?: BlinkView;
  readonly slowNet?: SlowNetView;
  readonly folioBolt?: FolioBoltView;
  readonly pages?: SeasonPages;
  readonly shelf?: ShelfView;
  readonly tactics?: TacticalSnapshot;
  readonly scenarioId?: ScenarioId;
  readonly rooms: readonly RoomScriptView[];
  readonly actors: readonly ActorScriptView[];
  readonly buildings: readonly BuildingScriptView[];
  readonly enemies?: readonly EnemyScriptView[];
  readonly worldMap?: { readonly version: string; readonly links: readonly { readonly from: string; readonly to: string }[]; readonly mobilityEdges?: readonly ReadonlyView<MobilityEdge>[] };
  readonly scenario?: { readonly catalogProgress: number; readonly remainingTicks: number; readonly blockedReason: string | null; readonly counterattackTick: number | null };
  readonly scenarioConfig?: unknown;
}

export type TaskKind = 'run' | 'jump' | 'climb' | 'move' | 'gather' | 'deliver' | 'build' | 'attack' | 'capture' | 'repair' | 'claim' | 'cast';
export type TaskStatus = 'queued' | 'running' | 'blocked' | 'completed' | 'failed' | 'cancelled';

export interface TaskDraft {
  readonly id: string;
  readonly actorId: EntityId;
  readonly roomId: EntityId;
  readonly kind: TaskKind;
  readonly priority: number;
  readonly status: TaskStatus;
  readonly blockedReason: string | null;
}

/** Authority-added provenance; tasks describe plans and do not execute actions. */
export interface TaskView extends TaskDraft {
  readonly source: 'rule';
  readonly sourceHash: string;
  readonly updatedAtTick: number;
}

export interface TaskQueueView {
  readonly items: readonly TaskView[];
}

export type MemoryValue =
  | null | boolean | number | string
  | readonly MemoryValue[]
  | { readonly [key: string]: MemoryValue };

/** Read-only JSON snapshot isolated by player and source version. */
export interface RuleMemory {
  readonly [key: string]: MemoryValue;
}
