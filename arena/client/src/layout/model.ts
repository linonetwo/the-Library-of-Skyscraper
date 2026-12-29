import { furnish, type Hall } from "./furniture.ts";

export type Cell = {x:number; y:number};
export type Anchor = Cell & {kind:string; floor:number; floorHalfSize:number};
export type Recipe = {version:1; fixed:Anchor[]; startRadius:number; kinds:string[]};
export type Room = Omit<Anchor,"floor"> & {id:string; center:Cell; zone:"fixed"|"start"|"explore"};
export type Layout = {floor:number; rooms:Room[]; links:{from:string; to:string; points:Cell[]}[]};
export type Draft = {recipe:Recipe; seed:number; floor:number; center:Cell; radius:number; fill:number};

export const themes:Record<string,Hall> = {library:"archives", energy:"workshop", habitat:"lounge", reading:"reading"};
export const zones = {
  fixed:{label:"固定",color:"#e9b263"},
  start:{label:"开局",color:"#63bca9"},
  explore:{label:"探索",color:"#869cc6"},
};
export const initial:Draft = {
  recipe:{version:1, fixed:[{x:0,y:0,kind:"library",floor:0,floorHalfSize:3}],startRadius:1,kinds:Object.keys(themes)},
  seed:1229, floor:0, center:{x:0,y:0}, radius:2, fill:4,
};
export function request({recipe,seed,floor,center,radius}:Draft){
  return {recipe,seed,floor,bounds:{x:center.x-radius,y:center.y-radius,width:radius*2+1,height:radius*2+1}};
}
export function anchor(d:Draft, room:Room, kind?:string):Draft {
  const {x,y}=room, {floor,recipe}=d;
  const fixed=recipe.fixed.filter(r=>r.floor!==floor || r.x!==x || r.y!==y);
  if(kind) fixed.push({x,y,floor,kind,floorHalfSize:3});
  return {...d,recipe:{...recipe,fixed}};
}
export function fittings(r:Room,fill:number){
  return furnish(themes[r.kind]??"reading",fill,!!((r.x+r.y)&1),r.floorHalfSize);
}
export function scene(layout:Layout,fill:number){
  const rooms=layout.rooms.map(r=>({
    id:r.id,kind:r.kind,x:r.center.x,z:r.center.y,half:r.floorHalfSize,
    fittings:fittings(r,fill),
  }));
  return {floor:layout.floor,rooms,links:layout.links};
}
