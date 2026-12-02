/** Integer cell-space proposals, never baked surfaces or verified routes. */
export interface LayoutRecipe { roomWidths: readonly number[]; roomDepthCells:number }
export interface Socket { id:string; x:number; y:number; z:number; facing:'east'|'west'|'north'|'south'; kind:'walk' }
export interface Candidate {id:string;op:'stampRoom'|'connectSockets'|'cutSlab'|'reserveVolume'|'placeStartSector';tags:string[];prefabId?:string;floorId?:string;bounds?:number[];sockets?:Socket[];socketRefs?:string[]}
export function macroLayoutCandidates(recipe:LayoutRecipe):Candidate[] {
  if (!recipe.roomWidths.length || recipe.roomWidths.some(w=>!Number.isInteger(w)||w<12 || w>14) || recipe.roomDepthCells!==12) throw new Error('Unsupported approved room dimensions');
  const rooms:Candidate[]=[];
  // Four rows around the permanent central opening: sixteen rooms per floor.
  const starts=[4,24,60,80];
  for(let floor=0;floor<6;floor++) for(let row=0;row<4;row++) for(let col=0;col<4;col++) for(const width of recipe.roomWidths){
    const x=starts[col],y=starts[row],id=`F${floor}/room-${row*4+col}/w${width}`,z=floor*4000;
    rooms.push({id,op:'stampRoom',tags:[`room/F${floor}/${row*4+col}`],prefabId:`room-${width}x12`,floorId:`F${floor}`,bounds:[x,y,x+width,y+12],sockets:[
      {id:id+'/east',x:x+width,y:y+6,z,facing:'east',kind:'walk'}, {id:id+'/west',x,y:y+6,z,facing:'west',kind:'walk'},
      {id:id+'/south',x:x+6,y:y+12,z,facing:'south',kind:'walk'}, {id:id+'/north',x:x+6,y,z,facing:'north',kind:'walk'}]});
  }
  const regions=[['archive-well',0,3,40,40,56,56],['chain-stacks',1,4,4,40,20,56],['celestial-hall',3,5,76,40,92,56]] as const;
  for(const [id,lo,hi,x,y,x2,y2] of regions){
    rooms.push({id,op:'reserveVolume',tags:['region'],bounds:[x,y,x2,y2,lo*4000,hi*4000]});
    for(let floor=lo+1;floor<=hi;floor++)rooms.push({id:`${id}/opening/F${floor}`,op:'cutSlab',tags:['opening'],floorId:`F${floor}`,bounds:[x,y,x2,y2]});
  }
  for(const id of ['south-west','north-east'])rooms.push({id,op:'placeStartSector',tags:['home'],floorId:'F0',bounds:id==='south-west'?[4,80,18,92]:[80,4,94,16]});
  return rooms;
}
/** Pair only facing ports on adjacent grid rooms; one explicit corridor per edge. */
export function adjacentSocketCandidates(selected:Candidate[]):Candidate[]{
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
  result.push({id:`link/${a.id}/${b.id}`,op:'connectSockets',tags:['adjacent-link'],floorId:a.floorId,socketRefs:[left.id,right.id],sockets:[left,right],prefabId:'walk-corridor-2'});
 }
 return result;
}
