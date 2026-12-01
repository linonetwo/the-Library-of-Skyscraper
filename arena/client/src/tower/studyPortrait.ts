/** Compose the existing registered SW sample layers; no replacement character art. */
export async function studyPortrait(){
 const canvas=document.createElement('canvas');canvas.width=canvas.height=192;const ctx=canvas.getContext('2d')!;
 const registration=await fetch('/assets/iso-v030-sample/equipment-registration.json').then(r=>{if(!r.ok)throw new Error('Portrait registration unavailable');return r.json();});
 for(const layer of registration.layers as string[]){
  const root='/assets/iso-v030-sample/'+layer;
  const atlas=await fetch(root+'.json').then(r=>{if(!r.ok)throw new Error('Portrait asset unavailable');return r.json();});
  const frame=Object.entries(atlas.frames).find(([id])=>id.includes('/SW/00'))?.[1] as {frame:{x:number;y:number;w:number;h:number};spriteSourceSize:{x:number;y:number}}|undefined;
  if(!frame)continue;
  const image=new Image();image.src=root+'.png';await image.decode();const f=frame.frame,p=frame.spriteSourceSize;ctx.drawImage(image,f.x,f.y,f.w,f.h,p.x,p.y,f.w,f.h);
 }
 return canvas;
}
