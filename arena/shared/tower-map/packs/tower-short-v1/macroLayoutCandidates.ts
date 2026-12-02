/** Candidate geometry only. Authority baking, clearance and fairness remain required. */
export interface LayoutRecipe { roomWidths: readonly number[]; roomDepthCells:number }
export interface Socket { id:string; x:number; y:number; z:number; facing:'east'|'west'; kind:'walk' }
export function macroLayoutCandidates(recipe:LayoutRecipe) {
  if (!recipe.roomWidths.length || recipe.roomWidths.some(w=>w<8 || w>14) || recipe.roomDepthCells!==12) throw new Error('Unsupported approved room dimensions');
  return Array.from({length:6},(_,floor)=>Array.from({length:16},(_,slot)=>recipe.roomWidths.map(width=>{
    const x=8+(slot%4)*20, y=8+Math.floor(slot/4)*20;
    const id=`F${floor}/room-${slot}/w${width}`;
    return {id,op:'stampRoom' as const,tags:[`room/F${floor}/${slot}`],prefabId:`room-${width}x12`,floorId:`F${floor}`,bounds:[x,y,x+width,y+12],
      sockets:[{id:id+'/east',x:x+width,y:y+6,z:floor*4000,facing:'east',kind:'walk'},{id:id+'/west',x,y:y+6,z:floor*4000,facing:'west',kind:'walk'}] as Socket[]};
  }))).flat(2).filter(room=>!(room.bounds[0]<56&&room.bounds[2]>40&&room.bounds[1]<56&&room.bounds[3]>40));
}
