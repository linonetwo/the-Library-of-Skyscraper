const fs=require('node:fs'),path=require('node:path'),{PNG}=require('pngjs');
const dir=__dirname,src=PNG.sync.read(fs.readFileSync(path.join(dir,'atlas-original.png')));
const layers=[],entries=[['base',0,460],['hair-bob',461,900],['hair-bun',901,1280],['mantle',1281,1827]];
fs.mkdirSync(path.join(dir,'registered'),{recursive:true});
const clamp=(v,l,h)=>Math.max(l,Math.min(h,v));
for(const [k,[name,left,right]] of entries.entries()){
const layer=new PNG({width:360,height:480});for(let y=0;y<480;y++)for(let x=0;x<360;x++){const accum=[0,0,0,0];
for(let yy=0;yy<4;yy++)for(let xx=0;xx<4;xx++){let X=x+(xx+.5)/4,Y=y+(yy+.5)/4,s,t;
 if(k===0){t=(Y-8)/.488;let blend=clamp((t-103)/119,0,1);blend=blend*blend*(3-2*blend);const shoulder=Math.exp(-((t-225)**2)/14800)*clamp((t-127)/59,0,1)*clamp((425-t)/40,0,1);s=210+(X-152)/(.50-.165*blend-.046*shoulder)}
 if(k===1){s=674+(X-152)/.34;t=275+(Y-4)/.315}
 if(k===2){s=1093+(X-152)/.36;t=272+(Y-5)/.335}
 if(k===3){s=1571+(X-152)/.306;t=279+(Y-66)/.347}
 s=Math.floor(s);t=Math.floor(t);if(s<left||s>=right||t<0||t>=src.height)continue;let i=4*(s+src.width*t),alpha=src.data[i+3]/255;let shade=1;
 if(k===0&&t>145&&t<295&&src.data[i+2]>src.data[i]){let bright=clamp((src.data[i]+src.data[i+1]-115)/125,0,1);const side=clamp((Math.abs(s-210)-45)/95,0,1);shade-=.19*bright*(.4+.6*side)*Math.exp(-((t-209)**2)/3200)}
 for(let c=0;c<3;c++)accum[c]+=src.data[i+c]*alpha*shade;accum[3]+=alpha}
 if(!accum[3])continue;let i=4*(x+360*y);for(let c=0;c<3;c++)layer.data[i+c]=Math.round(accum[c]/accum[3]);layer.data[i+3]=Math.round(accum[3]*255/16)}
fs.writeFileSync(path.join(dir,'registered',name+'.png'),PNG.sync.write(layer));layers.push(layer)}
const contact=new PNG({width:720,height:960});
for(let y=0;y<960;y++)for(let x=0;x<720;x++){let i=4*(x+720*y),j=4*(x%360+360*(y%480)),p=x<360?[211,201,184]:[198,186,164];
for(let layer of [layers[0],...(y>=480?[layers[3]]:[]),layers[x<360?1:2]]){let a=layer.data[j+3]/255;p=p.map((v,k)=>v*(1-a)+layer.data[j+k]*a)}
p.forEach((v,k)=>contact.data[i+k]=Math.round(v));contact.data[i+3]=255}
fs.writeFileSync(path.join(dir,'registered/contact.png'),PNG.sync.write(contact));
const {execFileSync}=require('node:child_process');fs.writeFileSync(path.join(dir,'camera-n.svg'),execFileSync(process.execPath,[path.join(dir,'camera-guide.mjs'),'N']));
