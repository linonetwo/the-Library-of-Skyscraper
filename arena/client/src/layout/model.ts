import { furnish, type Hall } from "./furniture.ts";
import defaultRecipe from "../../../shared/pcg-default.json" with {type:"json"};

export type Cell = {x:number; y:number};
export type Anchor = Cell & {kind:string; floor?:number; floorHalfSize:number};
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
const record=(v:unknown):v is Record<string,unknown> =>
  typeof v==="object" && v!==null && !Array.isArray(v);
const integer=(v:unknown,min:number,max:number):v is number =>
  typeof v==="number" && Number.isInteger(v) && v>=min && v<=max;
const knownKind=(v:unknown):v is string => typeof v==="string" && Object.hasOwn(themes,v);
const cell=(v:unknown,limit=100000):v is Cell =>
  record(v) && integer(v.x,-limit,limit) && integer(v.y,-limit,limit);

function isAnchor(v:unknown):v is Anchor {
  return record(v) && knownKind(v.kind) && integer(v.floorHalfSize,1,3) &&
    (v.floor===undefined || integer(v.floor,0,5)) && cell(v) &&
    Object.keys(v).every(k=>["x","y","kind","floorHalfSize","floor"].includes(k));
}
function isRecipe(v:unknown):v is Recipe {
  if(!record(v) || v.version!==1 || !integer(v.startRadius,0,6) ||
    (v.extraLinksPct!==undefined && !integer(v.extraLinksPct,0,100)) ||
    !Object.keys(v).every(k=>["version","startRadius","extraLinksPct","kinds","fixed"].includes(k))) return false;
  const {kinds,fixed}=v;
  return Array.isArray(kinds) && kinds.length>0 && kinds.every(knownKind) &&
    new Set(kinds).size===kinds.length && Array.isArray(fixed) && fixed.length<=4096 &&
    fixed.every(isAnchor) && new Set(fixed.map(r=>`${r.floor??0}:${r.x}:${r.y}`)).size===fixed.length;
}
export function readDraft(text:string):Draft {
  const data:unknown=JSON.parse(text);
  if(record(data)){
    const {recipe,center,radius,seed,floor,fill}=data;
    if(isRecipe(recipe) && integer(radius,0,8) && [0,1,2,3,5,8].includes(radius) &&
      cell(center,100000-radius) && integer(seed,0,0xffffffff) && integer(floor,0,5) && integer(fill,0,4))
      return {recipe,center,radius,seed,floor,fill};
  }
  throw Error("请选择当前版本的书库配方");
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
