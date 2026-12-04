const fs=require('node:fs'),path=require('node:path'),{PNG}=require(process.env.PNG_LIB||'pngjs'),dir=process.argv[2]||'.',original=PNG.sync.read(fs.readFileSync(path.join(dir,'original.png'))),p=PNG.sync.read(fs.readFileSync(path.join(dir,'original.png'))),out=new PNG({width:p.width,height:p.height});
const clamp=(v,l=0,h=1)=>Math.max(l,Math.min(h,v)),smooth=x=>{x=clamp(x);return x*x*(3-2*x)},dist=(x,y,a,b,c,d)=>{let s=clamp(((x-a)*(c-a)+(y-b)*(d-b))/((c-a)**2+(d-b)**2));return Math.hypot(x-a-s*(c-a),y-b-s*(d-b))};
// Remove each long nose stroke from its own skin patch, without altering eyes/lids.
for(let y=624;y<789;y++)for(let x=350;x<427;x++){let d=Math.min(dist(x,y,411,628,398,682),dist(x,y,398,682,371,718),dist(x,y,370,731,407,777)),f=1-smooth((d-6)/8);if(!f)continue;let i=4*(x+y*p.width),k=i+65*4;for(let c=0;c<3;c++)p.data[i+c]=Math.round((1-f)*original.data[i+c]+f*original.data[k+c])}
// Replace with a single restrained tapered pen mark; preserve the paper cheek.
for(let y=715;y<738;y++)for(let x=364;x<395;x++){let d=dist(x,y,373,723,385,728),w=1.3+1.0*Math.sin(Math.PI*clamp((x-373)/12)),f=clamp(w+.65-d);let i=4*(x+y*p.width);for(let c=0;c<3;c++)p.data[i+c]=Math.round((1-f)*p.data[i+c]+f*[113,72,57][c])}
const knots=[[0,0],[620,620],[718,685],[850,779],[1038,905],[1101,952],[1199,1039]];
// Edit only the ink's interior texture. Never remap silhouette alpha to shorten a mouth.
for(let y=806;y<=860;y++)for(let x=421;x<=619;x++){let d=Math.min(dist(x,y,434,846,487,844),dist(x,y,487,844,552,835),dist(x,y,552,835,592,827),dist(x,y,592,827,610,816));let f=1-smooth((d-7)/6);if(!f)continue;let i=4*(x+y*p.width),j=i-32*p.width*4;for(let c=0;c<3;c++)p.data[i+c]=Math.round((1-f)*original.data[i+c]+f*original.data[j+c])}
for(let y=815;y<853;y++)for(let x=450;x<580;x++){let t=clamp((x-458)/106),curve=843-5*t-14*t*t;if(x<458||x>564)continue;let w=.7+1.8*Math.sin(t*Math.PI),f=clamp(w+.8-Math.abs(y-curve));let i=4*(x+y*p.width);for(let c=0;c<3;c++)p.data[i+c]=Math.round((1-f)*p.data[i+c]+f*[92,55,41][c])}
function sourceY(y){let h=1;while(h<knots.length-1&&y>knots[h][1])h++;let [a,b]=knots[h-1],[c,d]=knots[h];return a+(y-b)*(c-a)/(d-b)}
for(let y=0;y<out.height;y++)for(let x=0;x<out.width;x++){let t=sourceY(y);if(t>=1198)continue;let cheek=.13*smooth((t-620)/180)*(1-.75*smooth((t-960)/120));let s=620+(x-620)/(1+cheek);
// Shorten the mouth locally by compressing its ink line and lower-lip mark.
if(s<0||s>=p.width-1||t<0)continue;let ix=Math.floor(s),iy=Math.floor(t),fx=s-ix,fy=t-iy,acc=[0,0,0,0];for(let j=0;j<2;j++)for(let k=0;k<2;k++){let h=4*(ix+k+(iy+j)*p.width),w=(k?fx:1-fx)*(j?fy:1-fy)*p.data[h+3]/255;for(let c=0;c<3;c++)acc[c]+=w*p.data[h+c];acc[3]+=w}if(!acc[3])continue;let i=4*(x+y*p.width);for(let c=0;c<3;c++)out.data[i+c]=Math.round(acc[c]/acc[3]);out.data[i+3]=Math.round(255*acc[3])}
fs.writeFileSync(path.join(dir,'c1b.png'),PNG.sync.write(out));
