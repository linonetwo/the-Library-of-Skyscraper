const fs=require('node:fs'),path=require('node:path'),{PNG}=require(process.env.PNG_LIB||'pngjs'),dir=__dirname,load=f=>PNG.sync.read(fs.readFileSync(path.join(dir,f))),save=(f,p)=>fs.writeFileSync(path.join(dir,f),PNG.sync.write(p));
const upper=['coat','face','hair'].map(slot=>`../coat-paper/${slot}-registered.png`);
const src=load('original.png'),[coat,face,hair]=upper.map(load),make=()=>new PNG({width:360,height:480});
// [source left x,y, source right x,y, registered left x,y, registered right x,y].
// Rowwise registration preserves facing; it does not reflect the boots.
const station=[[385,48,630,48,132,215,172,217],[373,305,627,310,131,235,174,242],[339,792,610,900,129,326,181,318],[385,1149,587,1265,143,379,187,369],[291,1390,464,1501,143,416,186,404]];
function map(X,Y){let s=0,alpha=.5;for(let k=0;k<3;k++){let target=station.map(r=>r[5]*(1-alpha)+r[7]*alpha);s=0;while(s<target.length-2&&Y>target[s+1])s++;let a=station[s],b=station[s+1],t=(Y-target[s])/(target[s+1]-target[s]),v=i=>a[i]+t*(b[i]-a[i]);alpha=Math.max(0,Math.min(1,(X-v(4))/(v(6)-v(4))));if(k===2){
const l=v(4),r=v(6),q=(X-l)/(r-l),delta=v(2)-v(0),sx=q<0?v(0)+(X-l)/.157:q>1?v(2)+(X-r)/.157:v(0)+q*delta;
return [sx,v(1)*(1-alpha)+v(3)*alpha]}}}
const lower=make();for(let y=205;y<426;y++)for(let x=85;x<237;x++){let sum=[0,0,0,0];for(let j=0;j<5;j++)for(let k=0;k<5;k++){let [s,t]=map(x+(j+.5)/5,y+(k+.5)/5);s=Math.floor(s);t=Math.floor(t);if(s<0||s>=src.width||t<0||t>=src.height)continue;let i=4*(s+t*src.width),a=src.data[i+3]/255;if(a<.035)continue;for(let c=0;c<3;c++)sum[c]+=src.data[i+c]*a;sum[3]+=a}if(sum[3]){let i=4*(x+y*360);for(let c=0;c<3;c++)lower.data[i+c]=Math.round(sum[c]/sum[3]);lower.data[i+3]=Math.round(255*sum[3]/25)}}
const mix=make();for(let i=0;i<mix.data.length;i+=4){let v=[0,0,0,0];for(const p of [lower,coat,face,hair]){let a=p.data[i+3]/255;for(let c=0;c<3;c++)v[c]=p.data[i+c]*a+v[c]*(1-a);v[3]=a+v[3]*(1-a)}if(v[3]){for(let c=0;c<3;c++)mix.data[i+c]=Math.round(v[c]/v[3]);mix.data[i+3]=Math.round(v[3]*255)}}
save('lower-registered.png',lower);save('full-fitting.png',mix);
function bottom(x0,x1){let B=-1,xs=[];for(let y=340;y<480;y++)for(let x=x0;x<x1;x++)if(lower.data[4*(x+y*360)+3]>=128){if(y>B){B=y;xs=[]}if(y===B)xs.push(x)}return [xs.length?Math.round(xs.reduce((a,b)=>a+b,0)/xs.length):null,B]}
function top(p){for(let y=0;y<p.height;y++)for(let x=0;x<p.width;x++)if(p.data[4*(x+y*p.width)+3]>=128)return y}
const wc=bottom(85,162),fc=bottom(162,235),crown=top(face),chin=116;
const record={canvas:[360,480],sourceDimensions:[src.width,src.height],station,groundAnchor:[152,408],leftSoleMeasured:wc,rightSoleMeasured:fc,measurementAlphaThreshold:128,skullCrownMeasured:crown,anatomicalChinRegistered:chin,headToWeightRatio:(wc[1]-crown)/(chin-crown),missing:['hands'],layers:['lower-registered.png',...upper]};fs.writeFileSync(path.join(dir,'registration.json'),JSON.stringify(record,null,2));console.log(record);
