const fs=require('node:fs'),{PNG}=require(process.env.PNG_BUNDLE||'/home/user/arena-v030-ai-entry/arena/e2e/node_modules/playwright-core/lib/utilsBundle.js');
const p=PNG.sync.read(fs.readFileSync(__dirname+'/atlas-original.png'));
const intervals=[];let start;
for(let x=0;x<=p.width;x++){let count=0;if(x<p.width)for(let y=0;y<p.height;y++)count+=p.data[(x+p.width*y)*4+3]>32;
if(count>0&&start===undefined)start=x;if(!count&&start!==undefined){intervals.push([start,x-1]);start=undefined}}
console.log(p.width,p.height,intervals);
if(intervals.length===4)for(const [k,[l,r]] of intervals.entries()){
let t=p.height,b=0;for(let y=0;y<p.height;y++)for(let x=l;x<=r;x++)if(p.data[(x+p.width*y)*4+3]>32){t=Math.min(t,y);b=Math.max(b,y)}
const q=new PNG({width:r-l+5,height:b-t+5});PNG.bitblt(p,q,l,t,r-l+1,b-t+1,2,2);fs.writeFileSync(__dirname+'/'+['base','hair-bob','hair-bun','mantle'][k]+'.png',PNG.sync.write(q));console.log(k,[l,t,r,b],q.width,q.height)}
