import {project, block, floor, furniture} from "./diorama";
import {fittings, zones, type Layout, type Cell, type Room} from "./model";

export type View = {panX:number;panY:number;zoom:number};
export const home:View={panX:0,panY:0,zoom:1};
export function draw(canvas:HTMLCanvasElement,layout:Layout,view:View,focus:string,fill:number,path:string[]){
  const c=canvas.getContext("2d")!, {clientWidth:w,clientHeight:h}=canvas;
  const ratio=Math.min(devicePixelRatio,2);
  canvas.width=w*ratio; canvas.height=h*ratio;
  const count=Math.sqrt(layout.rooms.length);
  const scale=Math.min(w*.91,h*1.65)/(16*count)*view.zoom;
  const origin=layout.rooms[Math.floor(layout.rooms.length/2)].center;
  const px=w/2+view.panX, py=h*.53+view.panY;
  const local=(p:Cell)=>project(p.x-origin.x,p.y-origin.y);
  c.scale(ratio,ratio); c.translate(px,py); c.scale(scale,scale);
  for(const link of layout.links){
    const points=link.points.map(local);
    for(const [width,color] of [[2.1,"#5f4e45"],[1.78,"#a27e5a"],[1.45,"#d4b58c"]] as const){
      c.beginPath();
      for (const point of points)c.lineTo(...point);
      c.lineWidth=width; c.strokeStyle=color; c.stroke();
    }
  }
  const rooms=[...layout.rooms].sort((a,b)=>(a.x+a.y)-(b.x+b.y));
  const hits:{x:number;y:number;r:Room}[]=[];
  for(const r of rooms){
    const [x,y]=local(r.center);
    hits.push({x,y,r});
    const size=r.floorHalfSize/3;
    c.save(); c.translate(x,y);
    c.save(); c.scale(size,size);
    const active=r.id===focus;
    floor(c,zones[r.zone].color,active,scale*size>4);
    c.restore();
    if(scale>3.5) {
      for(const f of fittings(r,fill).sort((a,b)=>(a.x+a.z)-(b.x+b.z))) furniture(c,f,scale>8);
    } else {
      block(c,-.7,-.7,1.4,1.4,0,.8,zones[r.zone].color);
    }
    if(active) {
      c.strokeStyle="#ffefad"; c.lineWidth=2/scale;
      c.beginPath(); c.moveTo(0,-3*size); c.lineTo(6*size,0); c.lineTo(0,3*size); c.lineTo(-6*size,0); c.closePath(); c.stroke();
    }
    c.restore();
  }
  if(path.length){
    const centers=new Map(hits.map(h=>[h.r.id,h]));
    const steps=path.flatMap(id=>centers.get(id)??[]);
    c.beginPath(); c.lineJoin="round";
    for(const {x,y} of steps)c.lineTo(x,y);
    c.strokeStyle="#114455";c.lineWidth=6/scale;c.stroke();
    c.strokeStyle="#89fff0";c.lineWidth=3/scale;c.stroke();
    for(const {x,y} of steps){
      c.beginPath();c.arc(x,y,4/scale,0,2*Math.PI);
      c.fillStyle="#fff6c5";c.fill();c.lineWidth=1.5/scale;c.strokeStyle="#114455";c.stroke();
    }
  }
  return (clientX:number,clientY:number)=>{
    const box=canvas.getBoundingClientRect();
    const u=(clientX-box.left-px)/scale,v=(clientY-box.top-py)/scale;
    return hits.find(({x,y,r})=>Math.abs(x-u)/2+Math.abs(y-v)<=r.floorHalfSize)?.r;
  };
}
