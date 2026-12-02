/** Integer cell-space proposals, never baked surfaces or verified routes. */
export interface LayoutRecipe { roomWidths: readonly number[]; roomDepthCells:number; regions?:readonly {id:string;floorMin:number;floorMax:number;bounds:readonly number[]}[] }
export interface Socket { id:string; x:number; y:number; z:number; facing:'east'|'west'|'north'|'south'; kind:'walk' }
export interface Candidate {id:string;op:'stampRoom'|'connectSockets'|'cutSlab'|'reserveVolume'|'placeStartSector';tags:string[];prefabId?:string;floorId?:string;bounds?:number[];sockets?:Socket[];socketRefs?:string[];path?:number[][]}
export function macroLayoutCandidates(recipe:LayoutRecipe):Candidate[] {
  if (new Set(recipe.roomWidths).size!==recipe.roomWidths.length || !recipe.roomWidths.length || recipe.roomWidths.some(w=>!Number.isInteger(w)||w<12 || w>14) || recipe.roomDepthCells!==12) throw new Error('Unsupported approved room dimensions');
  const rooms:Candidate[]=[];
  // Four rows around the permanent central opening: sixteen rooms per floor.
  const starts=[4,24,60,80];
  for(let floor=0;floor<6;floor++) for(let row=0;row<4;row++) for(let col=0;col<4;col++) for(const width of recipe.roomWidths){
    const x=starts[col],y=starts[row],id=`F${floor}/room-${row*4+col}/w${width}`,z=floor*4000;
    rooms.push({id,op:'stampRoom',tags:[`room/F${floor}/${row*4+col}`],prefabId:`room-${width}x12`,floorId:`F${floor}`,bounds:[x,y,x+width,y+12],sockets:[
      {id:id+'/east',x:x+width,y:y+6,z,facing:'east',kind:'walk'}, {id:id+'/west',x,y:y+6,z,facing:'west',kind:'walk'},
      {id:id+'/south',x:x+6,y:y+12,z,facing:'south',kind:'walk'}, {id:id+'/north',x:x+6,y,z,facing:'north',kind:'walk'}]});
  }
  const regions=(recipe.regions ?? []).map(r=>[r.id,r.floorMin,r.floorMax,...r.bounds] as const);
  for(const [id,lo,hi,x,y,x2,y2] of regions){
    rooms.push({id,op:'reserveVolume',tags:['region'],bounds:[x,y,x2,y2,lo*4000,hi*4000]});
    for(let floor=lo+1;floor<=hi;floor++)rooms.push({id:`${id}/opening/F${floor}`,op:'cutSlab',tags:['opening'],floorId:`F${floor}`,bounds:[x,y,x2,y2]});
  }
  for(const id of ['south-west','north-east'])rooms.push({id,op:'placeStartSector',tags:['home'],floorId:'F0',bounds:id==='south-west'?[4,80,18,92]:[80,4,94,16]});
  return rooms;
}
/** Pair only facing ports on adjacent grid rooms; one explicit corridor per edge. */
export function adjacentSocketCandidates(selected:Candidate[], openings:Candidate[]=[]):Candidate[]{
 const rooms=selected.filter(c=>c.op==='stampRoom');const result:Candidate[]=[];
 for(const a of rooms)for(const b of rooms){
  if(a.floorId!==b.floorId||!a.bounds||!b.bounds)continue;
  const [ax,ay]=a.bounds,[bx,by]=b.bounds;
  const horizontal=ay===by&&bx>ax&&((ax===24&&bx===60)||bx-ax===20);
  const vertical=ax===bx&&by>ay&&((ay===24&&by===60)||by-ay===20);
  if(!horizontal&&!vertical)continue;
  // Middle-row crossings would fill reserved voids; perimeter routes remain.
  if(horizontal&&ax===24&&(ay===24||ay===60))continue;
  if(vertical&&ay===24&&(ax===24||ax===60))continue;
  const left=a.sockets!.find(s=>s.facing===(horizontal?'east':'south'))!;
  const right=b.sockets!.find(s=>s.facing===(horizontal?'west':'north'))!;
  let path=[[left.x,left.y],[right.x,right.y]];
  const blocked=(points:number[][])=>points.slice(1).some((end,i)=>{
    const start=points[i],box=[Math.min(start[0],end[0])-1,Math.min(start[1],end[1])-1,Math.max(start[0],end[0])+1,Math.max(start[1],end[1])+1];
    return openings.some(o=>o.floorId===a.floorId&&o.bounds&&box[0]<o.bounds[2]&&box[2]>o.bounds[0]&&box[1]<o.bounds[3]&&box[3]>o.bounds[1]);
  });
  if(blocked(path)&&vertical){const bypass=ax<40?2:94;path=[[left.x,left.y],[left.x,left.y+2],[bypass,left.y+2],[bypass,right.y-2],[right.x,right.y-2],[right.x,right.y]];}
  if(blocked(path))throw new Error(`Corridor intersects opening: ${a.id} to ${b.id}`);
  result.push({id:`link/${a.id}/${b.id}`,op:'connectSockets',tags:['adjacent-link',`floor:${a.floorId}`,`from:${a.id.split('/').slice(0,2).join('/')}`,`to:${b.id.split('/').slice(0,2).join('/')}`],floorId:a.floorId,path,socketRefs:[left.id,right.id],sockets:[left,right],prefabId:'walk-corridor-2'});
 }
 return result;
}
