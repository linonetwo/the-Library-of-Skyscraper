import type {LayoutContext,LayoutOp} from '@skyscraper/arena-map-sdk';
export function generate(ctx:LayoutContext):LayoutOp[]{
 const result:LayoutOp[]=[];
 const rooms=ctx.candidates.byOp('stampRoom');
 for(let floor=0;floor<6;floor++)for(let slot=0;slot<16;slot++){
  const key=`room/F${floor}/${slot}`;
  const options=rooms.filter(c=>c.tags.includes(key));
  if(!options.length)throw new Error(`Missing candidate group ${key}`);
  const c=options[ctx.rng(key).int(0,options.length)];
  result.push({op:'stampRoom',key,candidateId:c.id,prefabId:c.prefabId});
 }
 for(const op of ['connectSockets','cutSlab'] as const)for(const c of ctx.candidates.byOp(op))result.push({op,key:c.id,candidateId:c.id,prefabId:c.prefabId});
 return result;
}
