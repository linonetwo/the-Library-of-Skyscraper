/** Map rules propose operations; the authority validates and applies them. */
export type MapStage = 'macro' | 'layout' | 'span' | 'stock';
export interface MapRandom { int(lo: number, hi: number): number }
export interface MapCandidate { readonly id: string; readonly tags: readonly string[]; readonly prefabId?: string }
/** Candidates are authority-supplied and sorted by stable ID. */
export interface StageCandidates<Op extends MapOpName> { byOp(op: Op): readonly MapCandidate[] }
export interface MapVolume { readonly id: string }
interface BaseContext {
  readonly volumes: { byTag(tag: string): readonly MapVolume[] };
  rng(streamName: string): MapRandom;
}
export interface MacroContext extends BaseContext { readonly stage: 'macro'; readonly candidates: StageCandidates<MacroOp['op']> }
export interface LayoutContext extends BaseContext { readonly stage: 'layout'; readonly candidates: StageCandidates<LayoutOp['op']> }
export interface SpanContext extends BaseContext {
  readonly stage: 'span';
  readonly candidates: StageCandidates<SpanOp['op']> & { bridgeSpans(volumeId: string, options: { widthCells: number }): readonly MapCandidate[] };
}
export interface StockContext extends BaseContext { readonly stage: 'stock'; readonly candidates: StageCandidates<StockOp['op']> }
export type MapContext = MacroContext | LayoutContext | SpanContext | StockContext;
interface ProposedOp { key: string; candidateId: string; prefabId?: string }
export type MacroOp = ProposedOp & { op: 'reserveVolume' | 'placeStartSector' };
export type LayoutOp = ProposedOp & { op: 'stampRoom' | 'connectSockets' | 'cutSlab' };
export type SpanOp = ProposedOp & { op: 'placeSpan' | 'placeLift' };
export type StockOp = ProposedOp & { op: 'placeSlot' | 'spawnGroup' };
export type MapOp = MacroOp | LayoutOp | SpanOp | StockOp;
export type MapOpName = MapOp['op'];
/** One module handles one stage; the compiler rejects union contexts. */
export type MapRuleModule =
  | { generate(ctx: MacroContext): MacroOp[] }
  | { generate(ctx: LayoutContext): LayoutOp[] }
  | { generate(ctx: SpanContext): SpanOp[] }
  | { generate(ctx: StockContext): StockOp[] };
