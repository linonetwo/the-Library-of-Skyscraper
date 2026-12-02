/** Map rules propose operations; the authority validates and applies them. */
export type MapStage = 'macro' | 'layout' | 'span' | 'stock';
export interface MapRandom { int(lo: number, hi: number): number }
export interface MapCandidate { readonly id: string }
export interface MapVolume { readonly id: string }
export interface MapContext {
  readonly stage: MapStage;
  readonly volumes: { byTag(tag: string): readonly MapVolume[] };
  readonly candidates: { bridgeSpans(volumeId: string, options: { widthCells: number }): readonly MapCandidate[] };
  rng(streamName: string): MapRandom;
}
export interface SpanContext extends MapContext { readonly stage: 'span' }
export interface MacroContext extends MapContext { readonly stage: 'macro' }
export interface LayoutContext extends MapContext { readonly stage: 'layout' }
export interface StockContext extends MapContext { readonly stage: 'stock' }
export type MapOpName = 'reserveVolume' | 'placeStartSector' | 'stampRoom' | 'connectSockets' | 'cutSlab' | 'placeSpan' | 'placeLift' | 'placeSlot' | 'spawnGroup';
export interface MapOp { op: MapOpName; key: string; candidateId: string; prefabId?: string }
export interface MapRuleModule { generate(ctx: any): MapOp[] }
