import {readFile,writeFile,mkdir} from 'node:fs/promises';
import {fileURLToPath} from 'node:url';
import {PNG} from 'pngjs';
const root=new URL('../../../client/public/assets/',import.meta.url);
export async function build(){
 const items=[];for(const direction of ['E','SW'])for(const layer of ['base','hair-bob','hair-bun','mantle']){
  const source=`doll-${direction.toLowerCase()}-r2/${layer}.png`, image=PNG.sync.read(await readFile(new URL(source,root)));
  let minX=image.width,minY=image.height,maxX=-1,maxY=-1;
  for(let y=0;y<image.height;y++)for(let x=0;x<image.width;x++)if(image.data[(y*image.width+x)*4+3]){minX=Math.min(minX,x);minY=Math.min(minY,y);maxX=Math.max(maxX,x);maxY=Math.max(maxY,y)}
  if(maxX<0)throw Error(`Empty layer: ${source}`);
  items.push({direction,layer,source,image,trim:{x:minX,y:minY,w:maxX-minX+1,h:maxY-minY+1}});
 }
 const width=Math.max(...items.map(i=>i.trim.w)),height=items.reduce((sum,i)=>sum+i.trim.h,0),atlas=new PNG({width,height});let y=0;
 const frames={};for(const i of items){const t=i.trim;PNG.bitblt(i.image,atlas,t.x,t.y,t.w,t.h,0,y);frames[`${i.direction}/${i.layer}`]={source:i.source,sourceSize:{w:i.image.width,h:i.image.height},trim:t,frame:{x:0,y,w:t.w,h:t.h},pivot:{x:152,y:408}};y+=t.h;}
 return {png:PNG.sync.write(atlas,{colorType:6,inputColorType:6}),metadata:{version:1,action:'idle',image:'atlas.png',size:{w:width,h:height},frames}};
}
export async function write(){const {png,metadata}=await build(),dir=new URL('doll-r2-atlas/',root);await mkdir(dir,{recursive:true});await writeFile(new URL('atlas.png',dir),png);await writeFile(new URL('atlas.json',dir),JSON.stringify(metadata,null,2)+'\n');}
if(process.argv[1]===fileURLToPath(import.meta.url))await write();
