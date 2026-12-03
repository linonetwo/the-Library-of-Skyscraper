import { Assets, Rectangle, Texture } from "pixi.js";

/** Local art-review data only. Every registered frame shares the source canvas and pivot. */
export interface R3Manifest {
  image: string;
  pivot: [number, number];
  frames: Record<string, {
    frame: {x:number;y:number;w:number;h:number};
    sourceSize: {w:number;h:number};
    trim: {x:number;y:number;w:number;h:number};
  }>;
  base: string;
  hair: {id:string; label:string}[];
  tops: {id:string; label:string}[];
}
export interface R3Preview { manifest:R3Manifest; textures:Record<string,Texture> }
export let readyR3Preview:R3Preview | undefined;
let pending:Promise<R3Preview> | undefined;
export function loadR3Preview():Promise<R3Preview> {
  return pending ??= (async () => {
    const response = await fetch('/assets/doll-r3-preview/atlas.json');
    if (!response.ok) throw new Error(`R3 注册图集尚未交付 (${response.status})`);
    const raw = await response.json() as {atlas:string;canvas:[number,number];anchor:[number,number];layers:Record<string,{rect:[number,number,number,number]}>};
    const manifest:R3Manifest = {image:raw.atlas,pivot:raw.anchor,base:"body",hair:[{id:"hair-bob",label:"短发"},{id:"hair-tail",label:"侧马尾"}],tops:[{id:"top-sailor",label:"水手上衣"},{id:"top-wrap",label:"青绿交领"}],frames:{}};
    for (const [id,{rect:[x,y,w,h]}] of Object.entries(raw.layers)) manifest.frames[id]={frame:{x,y,w,h},sourceSize:{w:raw.canvas[0],h:raw.canvas[1]},trim:{x:0,y:0,w,h}};
    const sheet = await Assets.load<Texture>(`/assets/doll-r3-preview/${manifest.image}`);
    const textures:Record<string,Texture> = {};
    for (const [id, item] of Object.entries(manifest.frames)) {
      const {frame,sourceSize,trim} = item;
      textures[id] = new Texture({source:sheet.source, frame:new Rectangle(frame.x,frame.y,frame.w,frame.h), orig:new Rectangle(0,0,sourceSize.w,sourceSize.h), trim:new Rectangle(trim.x,trim.y,trim.w,trim.h),label:`r3-preview:${id}`});
    }
    for (const id of [manifest.base,...manifest.hair.map(x=>x.id),...manifest.tops.map(x=>x.id)]) {
      if (!textures[id]) throw new Error(`R3 注册层缺失：${id}`);
    }
    return readyR3Preview = {manifest,textures};
  })();
}
