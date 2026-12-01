import fs from "node:fs/promises";
import { fileURLToPath } from "node:url";
import { createHash } from "node:crypto";
import sharp from "sharp";
import { furnitureSprites } from "./furniture.mjs";
import { floorSprites } from "./floor.mjs";

const here = path => fileURLToPath(new URL(path,import.meta.url));
const out=here("../../client/public/assets/iso-v080-library/");
const inputs=[here("source/furniture.png"),here("source/floor.png")];
const [furniture,floor]=await Promise.all([furnitureSprites(inputs[0]),floorSprites(inputs[1])]);
const sprites=[...furniture,...floor];
const atlas=[],frames={},assets={};
const width=1056,height=640;
for(const [i,{key,canvas,pivot,part,...registration}] of sprites.entries()) {
  const x=(i%8)*132+2;
  const y=i<8?2:206+Math.floor((i-8)/8)*76;
  const [w,h]=canvas;
  atlas.push({input:part.input,left:x+part.left,top:y+part.top});
  frames[key]={frame:{x,y,w,h},rotated:false,trimmed:false,sourceSize:{w,h},spriteSourceSize:{x:0,y:0,w,h},anchor:{x:pivot[0]/w,y:pivot[1]/h}};
  assets[key]={canvas,pivot,...registration};
}
await fs.mkdir(out,{recursive:true});
const write=(name,value)=>fs.writeFile(out+name,JSON.stringify(value,null,2)+"\n");
await Promise.all([
  sharp({create:{width,height,channels:4,background:{r:0,g:0,b:0,alpha:0}}}).composite(atlas).webp({lossless:true}).toFile(out+"library-atlas.webp"),
  write("library-atlas.json",{frames,meta:{image:"library-atlas.webp",format:"RGBA8888",size:{w:width,h:height},scale:"1"}}),
  write("manifest.json",{projection:{tile:[128,64],heightPxPerM:78.384},status:"visual-study",assets,
    sources:Object.fromEntries(await Promise.all(inputs.map(async path=>[path.split("/").at(-1),createHash("sha256").update(await fs.readFile(path)).digest("hex")])))}),
]);
