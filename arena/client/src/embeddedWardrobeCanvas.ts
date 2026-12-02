import {r2FrameIds,hasR2Coats,type R2Atlas} from './r2Atlas';
let source:Promise<{atlas:R2Atlas;image:HTMLImageElement}>|undefined;
function load(){return source??=(async()=>{const atlas:R2Atlas=await fetch('/assets/doll-r2-atlas/atlas.json').then(r=>r.json());const image=new Image();image.src=`/assets/doll-r2-atlas/${atlas.image}`;await image.decode();return {atlas,image};})();}
/** Static embedded preview shares registered frame selection, not the map's GPU resources. */
export async function prepareEmbeddedWardrobe(canvas:HTMLCanvasElement,direction:string,hair:'bob'|'bun'|'none',mantle:boolean,coat:'ink'|'field'){
 const {atlas,image}=await load();
 return ()=>{const ratio=Math.min(window.devicePixelRatio||1,3);canvas.width=540*ratio;canvas.height=620*ratio;canvas.style.width='540px';canvas.style.height='620px';const context=canvas.getContext('2d')!;context.scale(ratio,ratio);context.clearRect(0,0,540,620);
 for(const id of r2FrameIds(direction,hair,mantle,coat,hasR2Coats(atlas.frames,direction))){const {frame,trim,pivot}=atlas.frames[id];context.drawImage(image,frame.x,frame.y,frame.w,frame.h,238+(trim.x-pivot.x)*1.15,505+(trim.y-pivot.y)*1.15,trim.w*1.15,trim.h*1.15);}
 };
}
