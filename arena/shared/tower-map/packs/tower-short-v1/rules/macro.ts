import type {MacroContext,MacroOp} from '@skyscraper/arena-map-sdk';
export function generate(ctx:MacroContext):MacroOp[]{
 const reserved=ctx.candidates.byOp('reserveVolume').map(c=>({op:'reserveVolume' as const,key:c.id,candidateId:c.id}));
 const homes=[...ctx.candidates.byOp('placeStartSector')];
 if(homes.length<2)throw new Error('Two distinct home sectors required');
 const first=ctx.rng('home-seat-order').int(0,homes.length);const a=homes.splice(first,1)[0];
 const b=homes[ctx.rng('second-home').int(0,homes.length)];
 return [...reserved,{op:'placeStartSector',key:'seat-0',candidateId:a.id},{op:'placeStartSector',key:'seat-1',candidateId:b.id}];
}
