import { furnish, type Hall } from "./furniture.ts";
import defaultRecipe from "../../../shared/pcg-default.json" with {type:"json"};

export type Cell = {x:number; y:number};
export type Anchor = Cell & {kind:string; floor:number; floorHalfSize:number};
export type Recipe = {version:1; fixed:Anchor[]; startRadius:number; kinds:string[]; extraLinksPct?:number};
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
  recipe:defaultRecipe as Recipe,
  seed:1229, floor:0, center:{x:0,y:0}, radius:2, fill:4,
};
export function request({recipe,seed,floor,center,radius}:Draft){
  return {recipe,seed,floor,bounds:{x:center.x-radius,y:center.y-radius,width:radius*2+1,height:radius*2+1}};
}
export function anchor(d:Draft, room:Room, kind?:string):Draft {
  const {x,y}=room, {floor,recipe}=d;
  const fixed=recipe.fixed.filter(r=>(r.floor??0)!==floor || r.x!==x || r.y!==y);
  if(kind) fixed.push({x,y,floor,kind,floorHalfSize:room.floorHalfSize});
  return {...d,recipe:{...recipe,fixed}};
}
export function readDraft(text:string):Draft {
  const {recipe,center,radius,seed,floor,fill}=JSON.parse(text);
  const integers=[center.x,center.y,radius,seed,floor,fill,recipe.startRadius];
  const uses=[...recipe.kinds,...recipe.fixed.map((r:Anchor)=>r.kind)];
  const pct=recipe.extraLinksPct;
  if(recipe.version!==1 || !Array.isArray(recipe.kinds) || !recipe.kinds.length ||
    (pct!==undefined && (!Number.isInteger(pct) || pct<0 || pct>100)) ||
    !uses.every(kind=>Object.hasOwn(themes,kind)) || !integers.every(Number.isInteger) ||
    ![0,1,2,3,5,8].includes(radius) || fill<0 || fill>4) throw Error("请选择当前版本的书库配方");
  return {recipe,center,radius,seed,floor,fill};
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
