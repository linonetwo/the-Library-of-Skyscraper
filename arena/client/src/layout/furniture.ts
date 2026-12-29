// Metres. The footprints match the native module kit (X/Z, front = +Z).
export type ModuleName = "Archive" | "WritingDesk" | "Settle" | "SteamWall";
export type Fitting = {kind:ModuleName; x:number; z:number; lit:boolean};
export type Hall = "archives" | "workshop" | "lounge" | "reading";
export const hallNames = {archives:"藏书", workshop:"动力", lounge:"休息", reading:"阅览"};

// Keep the centre lines free for doors. Only approach the rear and front walls.
const sets:Record<Hall,ModuleName[]> = {
  archives:["Archive","Archive","WritingDesk","Archive"],
  workshop:["SteamWall","SteamWall","WritingDesk","Settle"],
  lounge:["SteamWall","Archive","Settle","Settle"],
  reading:["Archive","SteamWall","WritingDesk","WritingDesk"],
};
const compact:Record<Hall,ModuleName> = {
  archives:"Archive", workshop:"SteamWall", lounge:"Settle", reading:"WritingDesk",
};
export function furnish(use:Hall, fill:number, flip:boolean, half=3):Fitting[] {
  if(half<2 || !fill) return [];
  if(half===2) {
    const kind=compact[use];
    if(kind==="Archive" || kind==="SteamWall") return [{kind,x:flip?-.97:.97,z:-1.58,lit:false}];
    return [{kind,x:flip?-.99:.99,z:-1.44,lit:kind==="WritingDesk"}];
  }
  const slots = [[-1.65,-2.32],[1.65,-2.32],[-1.65,1.85],[1.65,1.85]];
  return sets[use].slice(0,fill).map((kind,index)=>{
    const [x,z]=slots[index];
    return {kind,x:flip?-x:x,z,lit:kind==="WritingDesk"};
  });
}
