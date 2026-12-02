import {Assets,type Texture} from 'pixi.js';
export type R2Direction='SW'|'E';
export const r2Registry={idle:{SW:{root:'/assets/doll-sw-r2',pivot:[152,408]},E:{root:'/assets/doll-e-r2',pivot:[152,408]}}} as const;
export const readyR2Textures:Partial<Record<R2Direction,Record<string,Texture>>>={};
const pending:Partial<Record<R2Direction,Promise<Record<string,Texture>>>>={};
export function loadSwRevision(direction:R2Direction='SW'){return pending[direction]??=Promise.all(['base','mantle','hair-bob','hair-bun'].map(async id=>[id,await Assets.load<Texture>(`${r2Registry.idle[direction].root}/${id}.png`)] as const)).then(entries=>readyR2Textures[direction]=Object.fromEntries(entries));}
export function r2Layers(direction:R2Direction,hair:'bob'|'bun'|'none',mantle:boolean){return ['base',...(mantle?['mantle']:[]),...(hair==='none'?[]:[`hair-${hair}`])].map(id=>`${r2Registry.idle[direction].root}/${id}.png`);}
export function supportsSwRevision(action:string,direction:string,moving:boolean,appearance:{outfit:string;hair:string;weapon?:boolean},cargo:number){return action==='idle'&&['SW','E'].includes(direction)&&!moving&&!appearance.weapon&&!cargo&&['none','scholar'].includes(appearance.outfit)&&['none','ivory','midnight'].includes(appearance.hair);}
