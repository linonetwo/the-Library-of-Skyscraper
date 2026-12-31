import {useEffect,useState} from "react";
import {initial,readDraft,request,type Draft,type Layout} from "./model";

const key="arena:layout:v1";
export function useDraft(){
  const [draft,set]=useState<Draft>(()=>{
    const saved=localStorage.getItem(key);
    try {return saved?readDraft(saved):initial} catch {return initial}
  });
  const [history,save]=useState<Draft[]>([]);
  const [future,redo]=useState<Draft[]>([]);
  const [error,notify]=useState("");
  const [result,display]=useState<{map:Layout;body:string}>();
  const body=JSON.stringify(request(draft));
  useEffect(()=>{
    const controller=new AbortController();
    notify("");
    void fetch("/api/pcg/generate",{method:"POST",body,signal:controller.signal,
      headers:{"Content-Type":"application/json"}})
      .then(async r=>{
        if(!r.ok)throw Error(`生成请求 ${r.status} · 请调整种子、坐标或配方`);
        return r.json();
      })
      .then(map=>{if(!controller.signal.aborted)display({map,body})})
      .catch(e=>{if(!controller.signal.aborted)notify(e.message)});
    return ()=>controller.abort();
  },[body]);
  const map=result?.body===body?result?.map:undefined;
  useEffect(()=>{if(map)localStorage.setItem(key,JSON.stringify(draft))},[map,draft]);
  function change(patch:Partial<Draft>){
    save([...history.slice(-49),draft]);redo([]);set({...draft,...patch});
  }
  const undo=history.length?()=>{redo([...future,draft]);set(history.at(-1)!);save(history.slice(0,-1))}:undefined;
  const repeat=future.length?()=>{save([...history,draft]);set(future.at(-1)!);redo(future.slice(0,-1))}:undefined;
  async function load(file:File){
    try {
      change(readDraft(await file.text()));
    } catch {notify("请选择编辑器导出的配方 JSON")}
  }
  return {draft,change,undo,repeat,load,map,error};
}

export function download(name:string,data:unknown) {
  const a=document.createElement("a");
  a.href=URL.createObjectURL(new Blob([JSON.stringify(data,null,2)],{type:"application/json"}));
  a.download=name+".json";a.click();
  setTimeout(()=>URL.revokeObjectURL(a.href),1000);
}
