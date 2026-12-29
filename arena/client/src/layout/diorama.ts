import type {Fitting} from "./furniture";

type Ink = CanvasRenderingContext2D;
type Point = [number,number];
const walnut="#603f39", brass="#dfa655";
export function project(x:number,z:number,h=0):Point {
  return [x-z,(x+z)*.5-h*1.224745];
}
function face(c:Ink, points:Point[], fill:string, edge?:string) {
  c.beginPath();
  for (const [x,y] of points) c.lineTo(x,y);
  c.closePath();
  c.fillStyle=fill;
  c.fill();
  if (edge) {c.strokeStyle=edge; c.lineWidth=.054; c.stroke();}
}
function prism(c:Ink,x:number,z:number,w:number,d:number,y:number,h:number,top:string,side=walnut,end="#45363a") {
  const a=project(x,z,y+h), b=project(x+w,z,y+h);
  const f=project(x,z+d,y+h), g=project(x+w,z+d,y+h);
  face(c,[f,g,project(x+w,z+d,y),project(x,z+d,y)],side);
  face(c,[b,g,project(x+w,z+d,y),project(x+w,z,y)],end);
  face(c,[a,b,g,f],top);
}
export const block=prism;

export function floor(c:Ink,color:string, selected:boolean, tiles:boolean) {
  block(c,-3,-3,6,6,-.55,.54,"#aa825b","#83644d","#503f3f");
  block(c,-3,-3,6,6,-.18,.18,color,color,"#885938");
  if(tiles) for(let i=-3;i<3;i++) for(let k=-3;k<3;k++) {
    const inside=Math.abs(i+.5)<1 && Math.abs(k+.5)<1;
    block(c,i+.025,k+.025,.95,.95,0,0,inside?color:(i+k)%2?"#d5bb91":"#c9ac84");
  }
  if(selected) face(c,[[0,-3],[6,0],[0,3],[-6,0]],"#ffdd8d36","#fff3b0");
}

export function furniture(c:Ink, item:Fitting, detail:boolean) {
  const {x,z,kind,widthScale=1}=item;
  function block(ctx:Ink,left:number,back:number,w:number,d:number,y:number,h:number,top:string,side?:string) {
    prism(ctx,x+(left-x)*widthScale,back,w*widthScale,d,y,h,top,side);
  }
  if(kind==="Archive") {
    block(c,x-1,z-.3,2,.6,0,1.96,"#b47545","#48333a");
    if(detail) for(let j=0;j<4;j++) {
      for(let i=0;i<9;i++) {
        const ink=["#914537","#d0925e","#43787c","#ddb178","#7a3844"][(i+2*j)%5];
        block(c,x-.91+i*.205,z+.26,.17,.08,.14+j*.45,.29+.05*(i%3),ink,ink);
      }
      block(c,x-1,z+.28,2,.1,.08+j*.45,.06,brass,"#a77752");
    }
    block(c,x-1.04,z-.32,2.08,.69,1.96,.09,"#d49c58");
  } else if(kind==="SteamWall") {
    block(c,x-1,z-.3,2,.48,0,1.68,"#527977","#34505c");
    for (const offset of [-.74,-.43,.44,.75])
      block(c,x+offset,z+.18,.12,.1,0,1.81,"#fac277","#c07241");
    for (const y of [.5,1.34]) block(c,x-.98,z+.19,1.96,.12,y,.1,brass,"#c07241");
    const [u,v]=project(x,z+.34,1.02);
    c.beginPath(); c.ellipse(u,v,.29,.38,.45,0,2*Math.PI);
    c.fillStyle="#edd4a6"; c.fill(); c.strokeStyle="#743f2d"; c.lineWidth=.09; c.stroke();
  } else if(kind==="Settle") {
    block(c,x-.8,z-.38,1.6,.76,0,.44,"#348079");
    block(c,x-.8,z-.39,1.6,.13,.44,.48,"#f3bd69","#265c59");
  } else {
    for(const dx of [-.72,.61]) block(c,x+dx,z-.32,.13,.65,0,.69,walnut);
    block(c,x-.8,z-.4,1.6,.8,.69,.1,"#ac6c47");
    block(c,x-.12,z-.25,.61,.43,.79,.04,"#fff2c9");
    if(item.lit) {
      block(c,x-.51,z-.14,.06,.06,.79,.39,brass,brass);
      block(c,x-.66,z-.29,.36,.36,1.12,.2,"#fffac5","#ffe7a8");
      const [u,v]=project(x-.48*widthScale,z-.11,1.21), glow=c.createRadialGradient(u,v,.03,u,v,1.6);
      glow.addColorStop(0,"#ffefa3b8");glow.addColorStop(1,"#ffe49700");
      c.fillStyle=glow; c.fillRect(u-1.6,v-1.6,3.2,3.2);
    }
  }
}
