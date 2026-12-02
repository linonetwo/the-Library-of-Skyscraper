const fs=require('node:fs'),path=require('node:path'),{createRequire}=require('node:module'),{PNG}=createRequire(path.resolve(__dirname,'../../../tools/r2-atlas/package.json'))('pngjs');
const read=(f)=>PNG.sync.read(fs.readFileSync(path.join(__dirname,f))),write=(f,p)=>fs.writeFileSync(path.join(__dirname,f),PNG.sync.write(p));const base=read('../../sw-idle/registered/base.png'),make=()=>new PNG({width:360,height:480});
const head=[[0,0],[360,0],[360,102],[208,103],[206,108],[199,113],[187,118],[178,120],[169,121],[160,124],[151,127],[137,126],[0,127]];
const farHand=[[117,201],[119,205],[125,209],[124,228],[120,236],[112,235],[107,228],[104,215]];
const nearHand=[[204,248],[210,253],[217,257],[225,258],[234,254],[237,256],[236,290],[196,291],[194,261]];
const lower=[[0,231],[119,232],[126,243],[136,225],[140,220],[148,255],[152,256],[166,251],[183,242],[194,233],[198,222],[208,226],[208,243],[202,254],[235,260],[360,260],[360,480],[0,480]];
function inside(x,y,p){let v=false;for(let i=0,j=p.length-1;i<p.length;j=i++){const [a,b]=p[i],[c,d]=p[j];if((b>y)!=(d>y)&&x<(c-a)*(y-b)/(d-b)+a)v=!v}return v}
const body=make(),ink=make();let count=0;for(let y=0;y<480;y++)for(let x=0;x<360;x++){const i=4*(x+y*360);if(!base.data[i+3])continue;let keep=[head,farHand,nearHand,lower].some(p=>inside(x+.5,y+.5,p));let [r,g,b]=base.data.subarray(i,i+3);if(x>124&&y>=213&&y<250&&r>g*1.58&&r>b*1.48)keep=false;if(x>200&&x<238&&y>=241&&y<260&&b>r*1.12)keep=false;base.data.copy(keep?body.data:ink.data,i,i,i+4);count+=!keep}
write('registered/body.png',body);write('registered/coat-ink.png',ink);
for(let i=0;i<base.data.length;i++)if((ink.data[i]||body.data[i])!==base.data[i]&&base.data[(i&~3)+3])throw Error('Original reconstruction differs');
console.log('Uniform texels:',count,'Exact reconstruction passed');
const field=make(),src=read('field-original.png');const [u,v,w]=[[75,965],[989,1280],[527,220]], [a,b,c]=[[117,211],[219,258],[173,120]];
// Inverse affine map pinned to both cuffs and the neck socket. Supersample premultiplied RGBA.
const cross=(x,y,U,V)=>x*V-y*U,det=cross(b[0]-a[0],b[1]-a[1],c[0]-a[0],c[1]-a[1]);
for(let y=0;y<480;y++)for(let x=0;x<360;x++){let acc=[0,0,0,0];for(let yy=0;yy<4;yy++)for(let xx=0;xx<4;xx++){
const X=x+(xx+.5)/4,Y=y+(yy+.5)/4;if(inside(X,Y,head)&&base.data[4*(x+y*360)+3]>16)continue;
const cuffLock=1-Math.exp(-((X-117)**2)/320-((Y-211)**2)/190);
const widthFactor=1+.19*Math.exp(-((Y-197)**2)/1250)*cuffLock,fitX=168+(X-168)/widthFactor;
const s=cross(fitX-a[0],Y-a[1],c[0]-a[0],c[1]-a[1])/det,t=cross(b[0]-a[0],b[1]-a[1],fitX-a[0],Y-a[1])/det;
const sx=Math.floor(u[0]+s*(v[0]-u[0])+t*(w[0]-u[0])),sy=Math.floor(u[1]+s*(v[1]-u[1])+t*(w[1]-u[1]));if(sx<0||sy<0||sx>=src.width||sy>=src.height)continue;let j=4*(sx+sy*src.width),alpha=src.data[j+3]/255;for(let k=0;k<3;k++)acc[k]+=src.data[j+k]*alpha;acc[3]+=alpha}
if(acc[3]){let j=4*(x+y*360);for(let k=0;k<3;k++)field.data[j+k]=Math.round(acc[k]/acc[3]);field.data[j+3]=Math.round(acc[3]/16*255)}}
// Full fitted teal underjacket, continuous from throat to both wrists and to the hips.
// Its opaque coverage follows the original cut, not rectangular samples of trousers.
for(let j=0;j<field.data.length;j+=4){let under=ink.data[j+3]/255;if(!under)continue;let f=field.data[j+3]/255,out=f+under*(1-f),v=.22*ink.data[j]+.55*ink.data[j+1]+.23*ink.data[j+2];
let cloth=[13+.32*v,22+.44*v,25+.43*v];for(let k=0;k<3;k++)field.data[j+k]=Math.round((field.data[j+k]*f+cloth[k]*under*(1-f))/out);field.data[j+3]=Math.round(out*255)}
write('registered/coat-field.png',field);
const sheet=new PNG({width:720,height:480}),hair=read('../../sw-idle/registered/hair-bob.png');for(let y=0;y<480;y++)for(let x=0;x<720;x++){let j=4*((x%360)+y*360),i=4*(x+720*y),p=[211,202,186];for(let layer of [body,x<360?ink:field,hair]){let f=layer.data[j+3]/255;p=p.map((v,k)=>v*(1-f)+layer.data[j+k]*f)}for(let k=0;k<3;k++)sheet.data[i+k]=Math.round(p[k]);sheet.data[i+3]=255}write('contact.png',sheet);
