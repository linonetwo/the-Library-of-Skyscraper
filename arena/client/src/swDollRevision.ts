import {Assets,Rectangle,Texture} from 'pixi.js';
import {r2FrameIds,type R2Atlas} from './r2Atlas';
import {isR2Direction,supportsR2Coats,type R2Direction} from "./r2Directions";
export type {R2Direction} from "./r2Directions";
export const readyR2Textures:Partial<Record<R2Direction,Record<string,Texture>>>={};
let atlasPending:Promise<R2Atlas>|undefined;
const pending:Partial<Record<R2Direction,Promise<Record<string,Texture>>>>={};
async function loadAtlas(){return atlasPending??=fetch('/assets/doll-r2-atlas/atlas.json').then(r=>{if(!r.ok)throw new Error(`R2 atlas ${r.status}`);return r.json() as Promise<R2Atlas>;});}
export function loadSwRevision(direction:R2Direction='SW'){
 return pending[direction]??=(async()=>{const atlas=await loadAtlas();const sheet=await Assets.load<Texture>(`/assets/doll-r2-atlas/${atlas.image}`);const textures:Record<string,Texture>={};
 for(const id of Object.keys(atlas.frames).filter(id=>id.startsWith(`${direction}/`))){
 const {frame,sourceSize,trim}=atlas.frames[id];
 textures[id.split('/')[1]]=new Texture({source:sheet.source,frame:new Rectangle(frame.x,frame.y,frame.w,frame.h),orig:new Rectangle(0,0,sourceSize.w,sourceSize.h),trim:new Rectangle(trim.x,trim.y,trim.w,trim.h),label:`r2-atlas:${id}`});
 }return readyR2Textures[direction]=textures;})();
}
export function r2Layers(direction:R2Direction,hair:'bob'|'bun'|'none',mantle:boolean,coat:'ink'|'field'='ink'){return r2FrameIds(direction,hair,mantle,coat,supportsR2Coats(direction)).map(id=>`r2-atlas:${id}`);}
export function supportsSwRevision(action:string,direction:string,moving:boolean,appearance:{outfit:string;hair:string;weapon?:boolean},cargo:number){return action==='idle'&&isR2Direction(direction)&&!moving&&!appearance.weapon&&!cargo&&['none','scholar'].includes(appearance.outfit)&&['none','ivory','midnight'].includes(appearance.hair);}
