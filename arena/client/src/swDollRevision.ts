import {Assets,type Texture} from 'pixi.js';
export let readySwTextures:Record<string,Texture>|undefined;
let pending:Promise<Record<string,Texture>>|undefined;
export function loadSwRevision(){return pending??=Promise.all(['base','mantle','hair-bob','hair-bun'].map(async id=>[id,await Assets.load<Texture>(`/assets/doll-sw-r2/${id}.png`)] as const)).then(entries=>readySwTextures=Object.fromEntries(entries));}
export function supportsSwRevision(action:string,direction:string,moving:boolean,appearance:{outfit:string;hair:string;weapon?:boolean},cargo:number){return action==='idle'&&direction==='SW'&&!moving&&!appearance.weapon&&!cargo&&['none','scholar'].includes(appearance.outfit)&&['none','ivory','midnight'].includes(appearance.hair);}
