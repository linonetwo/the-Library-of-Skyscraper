import {useEffect,useState} from "react";
import type {Draft, Layout, Room} from "./model";
import {request} from "./model";

export function useWalk(draft:Draft,map?:Layout,active?:Room) {
  const [origin,start]=useState<string>();
  const [path,setPath]=useState<string[]|null>();
  const [message,show]=useState("");
  const from=map?.rooms.find(r=>r.id===origin);
  const to=active?.id;
  const body=JSON.stringify(request(draft));
  useEffect(()=>{
    setPath(undefined);show("");
    if(!from || !to)return;
    if(from.id===to){setPath([to]);return}
    const controller=new AbortController();
    const params=new URLSearchParams({from:from.id,to});
    void fetch(`/api/pcg/generate?${params}`,{
      method:"POST",body,headers:{"Content-Type":"application/json"},signal:controller.signal,
    }).then(async r=>{
      const {route}=await r.json();
      if(!controller.signal.aborted){
        if(route===undefined)show("请连接支持试走的生成服务");
        else setPath(route);
      }
    }).catch(()=>{if(!controller.signal.aborted)show("路线请求中断，请重选终点")});
    return ()=>controller.abort();
  },[from,to,body]);
  const hint=message || (!from?"起点在窗口外，请扩大范围或重选起点":
    path===null?"当前窗口内无路，试试扩大范围":!path?"计算路线…":
    path.length===1?"已设起点，点选另一间房":
    `从 (${from.x}, ${from.y}) 出发 · 过 ${path.length-1} 座桥 · ${(path.length-1)*8} 米`);
  return {path:path??[],start,origin,hint};
}
