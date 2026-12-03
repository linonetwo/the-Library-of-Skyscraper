const fs=require('node:fs'),path=require('node:path'),{PNG}=require(path.join(__dirname,'../../tools/r2-atlas/node_modules/pngjs')),DIR=__dirname;
const src=PNG.sync.read(fs.readFileSync(path.join(DIR,'atlas-original.png'))),names=['body','hair-bob','hair-tail','top-sailor','top-wrap'],layers=[];
const box=[[120,0,360,724],[439,115,830,448],[837,110,1217,590],[1255,184,1646,582],[1690,193,2105,599]];
const rows=[[2,17],[129,117],[156,135],[297,205],[408,259],[537,320],[665,385],[723,418]];
function lerp(y,rows,a,b){let h=1;while(h<rows.length-1&&y>rows[h][a])h++;let i=h-1;return rows[i][b]+(y-rows[i][a])/(rows[h][a]-rows[i][a])*(rows[h][b]-rows[i][b])}
const fade=(v,l,h)=>Math.min(1,Math.max(0,(v-l)/(h-l)));
function pos(k,X,Y){if(k===0){let t=lerp(Y,rows,1,0),z=fade(t,102,165);z=z*z*(3-2*z);return [250+(X-152)/(.88-.24*z),t]}if(k===1){let swell=17*fade(X,158,190)*Math.exp(-((Y-49)**2)/1050);return [620+(X-135-swell)/.405,134+(Y-9)/.43]}if(k===2)return [975+(X-139)/.425,130+(Y-9)/.44];
// Registered cuffs follow the bare wrists; necklines remain below the base chin.
let t=k===3?202+(Y-134)/.33:207+(Y-134)/.33;
let left=k===3?1301:1736,right=k===3?1593:2048;
return [left+(X-90)*(right-left)/109,t]}
fs.mkdirSync(path.join(DIR,'registered'),{recursive:true});
for(const [k,name] of names.entries()){let p=new PNG({width:360,height:480});for(let Y=0;Y<480;Y++)for(let X=0;X<360;X++){let a=[0,0,0,0];for(let yy=0;yy<3;yy++)for(let xx=0;xx<3;xx++){let [s,t]=pos(k,X+(xx+.5)/3,Y+(yy+.5)/3);s=Math.floor(s);t=Math.floor(t);let [l,u,r,b]=box[k];if(s<l||s>=r||t<u||t>=b)continue;let i=4*(t*src.width+s),op=src.data[i+3]/255;if(op<.025)continue;for(let c=0;c<3;c++)a[c]+=src.data[i+c]*op;a[3]+=op}if(!a[3])continue;let i=4*(X+Y*360);for(let c=0;c<3;c++)p.data[i+c]=Math.round(a[c]/a[3]);p.data[i+3]=Math.round(255*a[3]/9)}
 if(k>0)for(let i=0;i<p.data.length;i+=4){let [r,g,b]=p.data.subarray(i,i+3);if(k===4&&g>r*.97&&g>b*1.08&&r<225){p.data[i]=r*.93;p.data[i+1]=Math.min(255,g*1.025)}if(k===3&&r>g*1.25&&g>b&&r>140){p.data[i+1]=g*.93;p.data[i+2]=b*.91}if((k===1||k===2)&&r<160&&g<130){p.data[i+1]=g*.97;p.data[i+2]=b*.99}}
 layers.push(p);fs.writeFileSync(path.join(DIR,'registered',name+'.png'),PNG.sync.write(p))}
// Keep the complete source registered for diagnostics. The runtime body is the union of
// coverage required by either top, not the bare undershirt's outer sleeve silhouettes.
fs.writeFileSync(path.join(DIR,'registered/body-uncovered.png'),PNG.sync.write(layers[0]));
for(let y=134;y<251;y++)for(let x=0;x<360;x++){let j=4*(x+y*360);if(y<205){
const shoulderEnd=165+10*fade(y,134,170),shoulderStart=136-12*fade(y,134,170);if(x<shoulderStart||x>shoulderEnd)layers[0].data.fill(0,j,j+4)
}else if((x<99||x>188)&&y<248){layers[0].data.fill(0,j,j+4)}}
fs.writeFileSync(path.join(DIR,'registered/body.png'),PNG.sync.write(layers[0]));
const sheet=new PNG({width:720,height:960}),atlas=new PNG({width:360*5,height:480});layers.forEach((p,i)=>PNG.bitblt(p,atlas,0,0,360,480,360*i,0));
for(let y=0;y<960;y++)for(let x=0;x<720;x++){let i=4*(x+y*720),j=4*(x%360+y%480*360),p=x<360?[226,221,209]:[217,221,212];for(let layer of [layers[0],layers[y<480?3:4],layers[x<360?1:2]]){let a=layer.data[j+3]/255;p=p.map((v,k)=>v*(1-a)+layer.data[j+k]*a)}p.forEach((v,k)=>sheet.data[i+k]=Math.round(v));sheet.data[i+3]=255}
for(let [n,p] of [['contact',sheet],['atlas',atlas]])fs.writeFileSync(path.join(DIR,n+'.png'),PNG.sync.write(p));
const manifest=JSON.stringify({direction:'SW',action:'idle',canvas:[360,480],anchor:[152,408],atlas:'atlas.png',drawOrder:['body','top','hair'],layers:Object.fromEntries(names.map((n,i)=>[n,{path:`registered/${n}.png`,rect:[360*i,0,360,480]}]))},null,2);
fs.writeFileSync(path.join(DIR,'manifest.json'),manifest);
const target=path.join(DIR,'../../../client/public/assets/doll-r3-preview');
fs.mkdirSync(target,{recursive:true});
fs.writeFileSync(path.join(target,'atlas.png'),PNG.sync.write(atlas));
fs.writeFileSync(path.join(target,'atlas.json'),manifest);
