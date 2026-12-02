import type { SpanContext, SpanOp } from '@skyscraper/arena-map-sdk';

/** Propose one two-cell bridge per archive well; the authority bakes and validates it. */
export function generate(ctx: SpanContext): SpanOp[] {
  const operations: SpanOp[] = [];
  for (const well of ctx.volumes.byTag('archive-well')) {
    const candidates = ctx.candidates.bridgeSpans(well.id, { widthCells: 2 });
    if (candidates.length === 0) continue;
    const choice = candidates[ctx.rng(`archive-well-bridge:${well.id}`).int(0, candidates.length)];
    operations.push({ op: 'placeSpan', key: `archive-well-bridge:${well.id}`,
      candidateId: choice.id, prefabId: 'brass-bridge-2' });
  }
  return operations;
}
