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
 for(const c of ctx.candidates.byOp('cutSlab'))result.push({op:'cutSlab',key:c.id,candidateId:c.id});
 const links=ctx.candidates.byOp('connectSockets');
 for(let floor=0;floor<6;floor++){
  const pool=links.filter(c=>c.tags.includes(`floor:F${floor}`));
  if(!pool.length)continue; // Candidate discovery pass; final pass receives actual port pairs.
  const parent:Record<string,string>={};
  for(let slot=0;slot<16;slot++){const id=`F${floor}/room-${slot}`;parent[id]=id;}
  const find=(id:string):string=>{while(parent[id]!==id){id=parent[id];}return id;};
  const random=ctx.rng(`topology/F${floor}/backbone`);
  for(let i=pool.length-1;i>0;i--){const j=random.int(0,i+1);[pool[i],pool[j]]=[pool[j],pool[i]];}
  let accepted=0;let hasLoop=false;
  for(const c of pool){
   const a=c.tags.find(t=>t.startsWith('from:'))!.slice(5),b=c.tags.find(t=>t.startsWith('to:'))!.slice(3);
   const x=find(a),y=find(b);
   const backbone=x!==y;
   if(backbone){parent[x]=y;accepted++;}
   const chooseLoop=!backbone&&(!hasLoop||ctx.rng(`topology/F${floor}/loop/${a}/${b}`).int(0,3)===0);
   if(chooseLoop)hasLoop=true;
   if(backbone||chooseLoop)result.push({op:'connectSockets',key:c.id,candidateId:c.id,prefabId:c.prefabId});
  }
  if(accepted!==15)throw new Error(`Disconnected candidate floor F${floor}`);
 }
 return result;
}
