import {useLayoutEffect, useRef} from "react";
import {Locate, Minus, Plus} from "lucide-react";
import {draw,home,type View} from "./plan";
import {zones, type Layout, type Room} from "./model";

type Props={map:Layout; active:Room; fill:number; select:(r:Room)=>void; focus:()=>void; view:View; set:(v:View)=>void; path:string[]};
export function Viewport({map,active,fill,select,focus,view,set,path}:Props) {
  const canvas=useRef<HTMLCanvasElement>(null);
  const pick=useRef<((x:number,y:number)=>Room|undefined)|undefined>(undefined);
  const drag=useRef({x:0,y:0,view});
  useLayoutEffect(()=>{
    const node=canvas.current!;
    const render=()=>{pick.current=draw(node,map,view,active.id,fill,path);};
    const observer=new ResizeObserver(render);
    observer.observe(node);
    render();
    return ()=>observer.disconnect();
  },[map,view,active,fill,path]);
  function zoom(multiplier:number){
    const zoom=Math.max(.5,Math.min(6,view.zoom*multiplier));
    set({zoom,panX:view.panX*zoom/view.zoom,panY:view.panY*zoom/view.zoom});
  }
  return <>
    <canvas ref={canvas} aria-label="等距房间预览" onPointerDown={e=>{
      e.currentTarget.setPointerCapture(e.pointerId);
      drag.current={x:e.clientX,y:e.clientY,view};
    }} onPointerMove={e=>{
      if(!e.currentTarget.hasPointerCapture(e.pointerId))return;
      const {x,y,view}=drag.current;
      set({...view,panX:view.panX+e.clientX-x,panY:view.panY+e.clientY-y});
    }} onPointerUp={e=>{
      const {x,y}=drag.current;
      const room=pick.current?.(e.clientX,e.clientY);
      if(room && Math.hypot(e.clientX-x,e.clientY-y)<5)select(room);
    }} onWheel={e=>zoom(e.deltaY<0?1.15:1/1.15)}/>
    <nav>
      <button aria-label="缩小" onClick={()=>zoom(.8)}><Minus size={16}/></button>
      <button onClick={()=>set(home)} title="图幅居中">{Math.round(view.zoom*100)}%</button>
      <button aria-label="放大" onClick={()=>zoom(1.25)}><Plus size={16}/></button>
      <button onClick={()=>{focus();set(home)}}><Locate size={16}/>以选中房间为中心</button>
    </nav>
    <footer>
      {Object.entries(zones).map(([id,z])=><span key={id}>
        <i style={{background:z.color}}/>{z.label} {map.rooms.filter(r=>r.zone===id).length}
      </span>)}
      <span className="wide">· {map.links.length} 条连接</span>
    </footer>
  </>;
}
