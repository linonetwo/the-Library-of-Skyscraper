import {readFile,writeFile,mkdir,readdir} from 'node:fs/promises';
import {fileURLToPath} from 'node:url';
import {PNG} from 'pngjs';
const root=new URL('../../../client/public/assets/',import.meta.url);
export const directionOrder=['E','SE','S','SW','W','NW','N','NE'];
export const layers=['base','hair-bob','hair-bun','mantle'];
export const outfitLayers=['body','coat-ink','coat-field'];
export async function build(assetRoot=root){
 const entries=await readdir(assetRoot,{withFileTypes:true});
 const names=new Set(entries.filter(e=>e.isDirectory()).map(e=>e.name));
 const directions=directionOrder.filter(d=>names.has(`doll-${d.toLowerCase()}-r2`));
 if(!directions.length)throw Error('No R2 direction directories');
 const items=[];for(const direction of directions){
 const directory=new URL(`doll-${direction.toLowerCase()}-r2/`,assetRoot);
 const files=new Set(await readdir(directory));
 const present=outfitLayers.filter(layer=>files.has(`${layer}.png`));
 if(present.length && present.length!==outfitLayers.length)throw Error(`Incomplete outfit layers for ${direction}: expected ${outfitLayers.join(', ')}`);
 for(const layer of [...layers,...(present.length?outfitLayers:[])]){
  const source=`doll-${direction.toLowerCase()}-r2/${layer}.png`, image=PNG.sync.read(await readFile(new URL(source,assetRoot)));
  let minX=image.width,minY=image.height,maxX=-1,maxY=-1;
  for(let y=0;y<image.height;y++)for(let x=0;x<image.width;x++)if(image.data[(y*image.width+x)*4+3]){minX=Math.min(minX,x);minY=Math.min(minY,y);maxX=Math.max(maxX,x);maxY=Math.max(maxY,y)}
  if(maxX<0)throw Error(`Empty layer: ${source}`);
  items.push({direction,layer,source,image,trim:{x:minX,y:minY,w:maxX-minX+1,h:maxY-minY+1}});
 }}
 // Stable shelf packing: one extruded pixel and one transparent gutter on all sides.
 const area=items.reduce((sum,i)=>sum+(i.trim.w+4)*(i.trim.h+4),0);
 const width=Math.max(Math.max(...items.map(i=>i.trim.w+4)),Math.ceil(Math.sqrt(area)));
 let x=0,y=0,rowHeight=0;
 for(const i of items){const w=i.trim.w+4,h=i.trim.h+4;if(x+w>width){x=0;y+=rowHeight;rowHeight=0}i.placement={x:x+2,y:y+2};x+=w;rowHeight=Math.max(rowHeight,h)}
 const height=y+rowHeight,atlas=new PNG({width,height});
 const frames={};for(const i of items){const t=i.trim,p=i.placement;PNG.bitblt(i.image,atlas,t.x,t.y,t.w,t.h,p.x,p.y);
  for(let dy=-1;dy<=t.h;dy++)for(let dx=-1;dx<=t.w;dx++){if(dx>=0&&dx<t.w&&dy>=0&&dy<t.h)continue;const sx=t.x+Math.max(0,Math.min(t.w-1,dx)),sy=t.y+Math.max(0,Math.min(t.h-1,dy));const from=(sy*i.image.width+sx)*4,to=((p.y+dy)*width+p.x+dx)*4;i.image.data.copy(atlas.data,to,from,from+4)}
  frames[`${i.direction}/${i.layer}`]={source:i.source,sourceSize:{w:i.image.width,h:i.image.height},trim:t,frame:{x:p.x,y:p.y,w:t.w,h:t.h},pivot:{x:152,y:408}};
 }

 return {png:PNG.sync.write(atlas,{colorType:6,inputColorType:6}),metadata:{version:1,action:'idle',image:'atlas.png',size:{w:width,h:height},frames}};
}
export async function write(){const {png,metadata}=await build(),dir=new URL('doll-r2-atlas/',root);await mkdir(dir,{recursive:true});await writeFile(new URL('atlas.png',dir),png);await writeFile(new URL('atlas.json',dir),JSON.stringify(metadata,null,2)+'\n');}
if(process.argv[1]===fileURLToPath(import.meta.url))await write();
