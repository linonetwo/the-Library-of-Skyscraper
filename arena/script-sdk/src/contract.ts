import type {
  AuthorizedWorldView, EntityId, PlayerScriptView, RuleMemory,
  SquadScriptView, TaskQueueView, TaskDraft,
} from './views.ts';
import type { ChantBlink, ChantFolioBolt, ChantInkStrike, ChantSlowNet } from './chant.ts';

export interface RuleExecutionLimits {
  readonly maxIntents: number;
  readonly maxTaskPatches: number;
  readonly maxLogEntries: number;
  readonly maxMemoryBytes: number;
  readonly remainingBudgetTokens: number;
}

export interface RuleContext {
  readonly tick: number;
  readonly player: PlayerScriptView;
  readonly squad: SquadScriptView;
  readonly world: AuthorizedWorldView;
  readonly tasks: TaskQueueView;
  readonly memory: RuleMemory;
  readonly limits: RuleExecutionLimits;
}

export interface BaseIntentDraft {
  readonly actorId: EntityId;
  readonly priority: number;
  readonly reason?: string;
}

export interface MoveIntentDraft extends BaseIntentDraft {
  readonly type: 'move';
  readonly roomId: EntityId;
}

export interface RunIntentDraft extends BaseIntentDraft { readonly type: 'run'; readonly viaRoomId: EntityId; readonly roomId: EntityId }
export interface JumpIntentDraft extends BaseIntentDraft { readonly type: 'jump'; readonly edgeId: string }
export interface ClimbIntentDraft extends BaseIntentDraft { readonly type: 'climb'; readonly edgeId: string }

export interface GatherIntentDraft extends BaseIntentDraft { readonly type: 'gather' }
export interface ScanShelfIntentDraft extends BaseIntentDraft { readonly type: 'scanShelf'; readonly shelfId: EntityId }
export interface IdentifyShelfIntentDraft extends BaseIntentDraft { readonly type: 'identifyShelf'; readonly shelfId: EntityId }
export interface DeliverIntentDraft extends BaseIntentDraft { readonly type: 'deliver' }
export interface AttackIntentDraft extends BaseIntentDraft { readonly type: 'attack'; readonly targetId?: EntityId }
export interface RepairIntentDraft extends BaseIntentDraft { readonly type: 'repair'; readonly buildingId: EntityId }
export interface ClaimIntentDraft extends BaseIntentDraft { readonly type: 'claim'; readonly roomId: EntityId }
/** Keep the training skill literal stable for published rules with exhaustive cost tables. */
export interface CastIntentDraft extends BaseIntentDraft { readonly type: 'cast'; readonly skillId: 'ink-strike'; readonly targetId: EntityId }
export interface BlinkIntentDraft extends BaseIntentDraft { readonly type: 'cast'; readonly skillId: 'blink'; readonly targetId: EntityId }
export interface SlowNetIntentDraft extends BaseIntentDraft { readonly type: 'cast'; readonly skillId: 'slow-net'; readonly targetId: EntityId }
export interface FolioBoltIntentDraft extends BaseIntentDraft { readonly type: 'cast'; readonly skillId: 'folio-bolt'; readonly targetId: EntityId }
export interface CaptureIntentDraft extends BaseIntentDraft { readonly type: 'capture' }

export interface BuildIntentDraft extends BaseIntentDraft {
  readonly type: 'build';
  readonly roomId: EntityId;
  readonly kind: 'tower' | 'catalog';
}

/** Intent names follow the authority commands; capture and claim have distinct behavior. */
export type ActionIntentDraft =
  | MoveIntentDraft | RunIntentDraft | JumpIntentDraft | ClimbIntentDraft | GatherIntentDraft | DeliverIntentDraft
  | AttackIntentDraft | CaptureIntentDraft | BuildIntentDraft | RepairIntentDraft | ClaimIntentDraft | CastIntentDraft;

export interface RuleMemoryPatch {
  readonly set?: RuleMemory;
  readonly remove?: readonly string[];
}

export type TaskPatchDraft =
  | { readonly type: 'upsert'; readonly task: TaskDraft }
  | { readonly type: 'remove'; readonly taskId: string };

/** Shelf actions are not task labels. Keep the default union compatible with
 * archived rules that copy every intent.type into a task.kind. */
export type ShelfIntentDraft = ScanShelfIntentDraft | IdentifyShelfIntentDraft;
type BlinkRuleIntents = ActionIntentDraft | ShelfIntentDraft | BlinkIntentDraft;
type SlowNetRuleIntents = BlinkRuleIntents | SlowNetIntentDraft;
export interface RuleDecisionResult<Intent extends SlowNetRuleIntents | FolioBoltIntentDraft = ActionIntentDraft> {
  /** Season production at a scanned and identified shelf, in lieu of another action. */
  readonly invokePage?: { readonly actorId: EntityId; readonly shelfId: EntityId; readonly key: string };
  readonly intents: readonly Intent[];
  readonly memoryPatch?: RuleMemoryPatch;
  readonly taskPatches?: readonly TaskPatchDraft[];
}

export type ShelfRuleDecisionResult = RuleDecisionResult<ActionIntentDraft | ShelfIntentDraft>;
/** Opt in to blink without widening the cast branch of archived action rules. */
export type BlinkRuleDecisionResult = RuleDecisionResult<BlinkRuleIntents>;
export type SlowNetRuleDecisionResult = RuleDecisionResult<SlowNetRuleIntents>;
export type FolioBoltRuleDecisionResult = RuleDecisionResult<SlowNetRuleIntents | FolioBoltIntentDraft>;

/** The compiler opts into new skills; existing module consumers keep their cast union. */
export interface ActionRuleModule<Result extends FolioBoltRuleDecisionResult = SlowNetRuleDecisionResult> {
  decide(ctx: RuleContext): Result;
  chantInkStrike?: ChantInkStrike;
  chantBlink?: ChantBlink;
  chantSlowNet?: ChantSlowNet;
  chantFolioBolt?: ChantFolioBolt;
}
