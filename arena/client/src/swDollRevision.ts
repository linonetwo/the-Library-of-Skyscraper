import {Assets,Rectangle,Texture} from 'pixi.js';
import {atlasGeometry,r2FrameIds,type R2Atlas} from './r2Atlas';
export type R2Direction='SW'|'E';
export const r2Registry={idle:{SW:{pivot:[152,408]},E:{pivot:[152,408]}}} as const;
export const readyR2Textures:Partial<Record<R2Direction,Record<string,Texture>>>={};
let atlasPending:Promise<R2Atlas>|undefined;
const pending:Partial<Record<R2Direction,Promise<Record<string,Texture>>>>={};
async function loadAtlas(){return atlasPending??=fetch('/assets/doll-r2-atlas/atlas.json').then(r=>{if(!r.ok)throw new Error(`R2 atlas ${r.status}`);return r.json() as Promise<R2Atlas>;});}
export function loadSwRevision(direction:R2Direction='SW'){
 return pending[direction]??=(async()=>{const atlas=await loadAtlas();if(atlas.version!==1||atlas.action!=='idle')throw new Error('Unsupported R2 atlas');const sheet=await Assets.load<Texture>(`/assets/doll-r2-atlas/${atlas.image}`);const textures:Record<string,Texture>={};
 for(const id of r2FrameIds(direction,'bob',true).concat(`${direction}/hair-bun`)){
 const raw=atlas.frames[id];if(!raw)throw new Error(`Missing registered frame ${id}`);const {frame,sourceSize,trim,pivot}=atlasGeometry(raw);
 if(pivot.x!==152||pivot.y!==408)throw new Error(`Unexpected pivot ${id}`);
 textures[id.split('/')[1]]=new Texture({source:sheet.source,frame:new Rectangle(frame.x,frame.y,frame.w,frame.h),orig:new Rectangle(0,0,sourceSize.w,sourceSize.h),trim:new Rectangle(trim.x,trim.y,trim.w,trim.h),label:`r2-atlas:${id}`});
 }return readyR2Textures[direction]=textures;})();
}
export function r2Layers(direction:R2Direction,hair:'bob'|'bun'|'none',mantle:boolean){return r2FrameIds(direction,hair,mantle).map(id=>`r2-atlas:${id}`);}
export function supportsSwRevision(action:string,direction:string,moving:boolean,appearance:{outfit:string;hair:string;weapon?:boolean},cargo:number){return action==='idle'&&['SW','E'].includes(direction)&&!moving&&!appearance.weapon&&!cargo&&['none','scholar'].includes(appearance.outfit)&&['none','ivory','midnight'].includes(appearance.hair);}
