import {hasR2Coats} from "./r2Atlas";
import atlas from '../public/assets/doll-r2-atlas/atlas.json';
/** Names may precede delivery; availability comes only from actual atlas frames. */
export const r2DirectionMetadata={SW:{name:'左前 SW'},E:{name:'右侧 E'},SE:{name:'右前 SE'},N:{name:'背面 N'}} as const;
export type R2Direction=keyof typeof r2DirectionMetadata;
const frames:Record<string,unknown>=atlas.frames;
export const r2Directions=(Object.keys(r2DirectionMetadata) as R2Direction[]).filter(direction=>['mantle','hair-bob','hair-bun'].every(layer=>`${direction}/${layer}` in frames)&&(`${direction}/base` in frames||hasR2Coats(frames,direction)));
export function isR2Direction(direction:string):direction is R2Direction{return r2Directions.includes(direction as R2Direction);}

export function initialR2Direction(search:string){const facing=new URLSearchParams(search).get('facing')??'';return isR2Direction(facing)?facing:r2Directions[0];}

export function supportsR2Coats(direction:string){return hasR2Coats(frames,direction);}

export function initialR2Coat(search:string):'ink'|'field'{return new URLSearchParams(search).get('coat')==='field'?'field':'ink';}
