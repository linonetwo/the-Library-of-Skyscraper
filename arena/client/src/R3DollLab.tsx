import {useEffect, useRef, useState} from "react";
import {Application} from "pixi.js";
import {DollRenderer} from "./DollRenderer";
import {loadR3Preview, type R3Preview} from "./r3Preview";

/** Independent static art review, never used by an actual match. */
export default function R3DollLab() {
  const host=useRef<HTMLDivElement>(null);
  const [preview,setPreview]=useState<R3Preview>();
  const query=new URLSearchParams(window.location.search);
  const [hair,setHair]=useState(query.get("hair")==="1"?1:0), [top,setTop]=useState(query.get("top")==="1"?1:0), [error,setError]=useState("");
  const app=useRef<Application | undefined>(undefined), doll=useRef<DollRenderer | undefined>(undefined);
  useEffect(()=>{let active=true; const a=new Application();
    void (async()=>{await a.init({width:540,height:620,resolution:Math.min(devicePixelRatio||1,2),autoDensity:true,backgroundAlpha:0,antialias:true,autoStart:false});
      if(!active){a.destroy(true,{children:true});return;}
      const d=new DollRenderer({});d.node.position.set(270,570);a.stage.addChild(d.node);host.current!.appendChild(a.canvas);app.current=a;doll.current=d;
      setPreview(await loadR3Preview());
    })().catch(e=>{if(active)setError(String(e));});
    return()=>{active=false; if(app.current){app.current.destroy(true,{children:true});app.current=undefined;}};
  },[]);
  useEffect(()=>{if(!preview||!doll.current||!app.current)return; const {manifest,textures}=preview;
    const ids=[manifest.base,manifest.tops[top].id,manifest.hair[hair].id];
    doll.current.updateR3Preview(textures,ids,manifest.pivot,Math.min(1,530/manifest.pivot[1])); app.current.render();
    if(host.current){host.current.dataset.ready='true';host.current.dataset.layers=ids.join(',');}
  },[preview,hair,top]);
  const map=`/camera-sample?dollRevision=r3&hair=${hair}&top=${top}`;
  return <main style={{background:'#eee9df',color:'#40382e',minHeight:'100vh',padding:'24px',textAlign:'center',fontFamily:'serif'}}>
    <p><a href="/animation-lab">← 动作工坊</a>　·　R3 独立美术审查</p><h1>角色分层试衣</h1>
    <p>左前 SW 静止候选 · 未批准 · 不代表比赛角色、其他方向或动作</p>
    <div ref={host} data-testid="r3-doll" data-ready="false" aria-label="R3 纸娃娃画布" />
    {error&&<p role="alert">{error}</p>}
    {preview&&<p><label>发型 <select aria-label="R3发型" value={hair} onChange={e=>setHair(+e.target.value)}>{preview.manifest.hair.map((x,i)=><option key={x.id} value={i}>{x.label}</option>)}</select></label>　<label>上衣 <select aria-label="R3上衣" value={top} onChange={e=>setTop(+e.target.value)}>{preview.manifest.tops.map((x,i)=><option key={x.id} value={i}>{x.label}</option>)}</select></label>　<a href={map}>地图相机样板 →</a></p>}
  </main>;
}
