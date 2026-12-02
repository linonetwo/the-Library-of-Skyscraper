export interface AtlasFrame {frame:{x:number;y:number;w:number;h:number};trim:{x:number;y:number;w:number;h:number};sourceSize:{w:number;h:number};pivot:{x:number;y:number}}
export interface R2Atlas {version:number;action:string;image:string;frames:Record<string,AtlasFrame>}
export function r2FrameIds(direction:string,hair:'bob'|'bun'|'none',mantle:boolean,coat:'ink'|'field'='ink',layered=false){return [...(layered?['body',`coat-${coat}`]:['base']),...(mantle?['mantle']:[]),...(hair==='none'?[]:[`hair-${hair}`])].map(layer=>`${direction}/${layer}`);}
export function atlasGeometry(frame:AtlasFrame){if(frame.frame.w!==frame.trim.w||frame.frame.h!==frame.trim.h||frame.trim.x<0||frame.trim.y<0||frame.trim.x+frame.trim.w>frame.sourceSize.w||frame.trim.y+frame.trim.h>frame.sourceSize.h)throw new Error('Invalid R2 atlas registration');return frame;}

export function hasR2Coats(frames:Record<string,unknown>,direction:string){return ['body','coat-ink','coat-field'].every(layer=>`${direction}/${layer}` in frames);}
