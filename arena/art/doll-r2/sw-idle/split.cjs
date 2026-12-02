const fs=require('node:fs'),path=require('node:path'),{createRequire}=require('node:module');
const {PNG}=createRequire(path.resolve(__dirname,'../../tools/r2-atlas/package.json'))('pngjs');
const p=PNG.sync.read(fs.readFileSync(__dirname+'/atlas-original.png'));
for(const [id,a,z] of [['base',0,405],['hair-bob',405,875],['hair-bun',875,1335],['mantle',1335,1774]]){
 let l=z,r=a,t=p.height,b=0;
 for(let y=0;y<p.height;y++)for(let x=a;x<z;x++)if(p.data[4*(x+y*p.width)+3]>24){l=Math.min(x,l);r=Math.max(x,r);t=Math.min(y,t);b=Math.max(y,b)}
 l=Math.max(a,l-2);r=Math.min(z-1,r+2);t=Math.max(0,t-2);b=Math.min(p.height-1,b+2);
 const q=new PNG({width:r-l+1,height:b-t+1});PNG.bitblt(p,q,l,t,q.width,q.height,0,0);
 for(let i=0;i<q.data.length;i+=4)if(q.data[i+3]<8)q.data.fill(0,i,i+4);
 fs.writeFileSync(__dirname+'/'+id+'.png',PNG.sync.write(q));console.log(id,l,t,q.width,q.height);
}
