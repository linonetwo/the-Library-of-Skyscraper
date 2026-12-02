import {useEffect,useRef,useState} from 'react';
import {Application,Assets,type Texture} from 'pixi.js';
import {DollRenderer} from './DollRenderer';
export default function SwDollLab(){
 const host=useRef<HTMLDivElement>(null),doll=useRef<DollRenderer | undefined>(undefined),app=useRef<Application | undefined>(undefined),textures=useRef<Record<string,Texture> | undefined>(undefined);
 const [hair,setHair]=useState<'bob'|'bun'|'none'>('bob'),[mantle,setMantle]=useState(true),[error,setError]=useState('');
 useEffect(()=>{let disposed=false;const a=new Application();void(async()=>{await a.init({width:680,height:760,background:'#243239',antialias:true});const entries=await Promise.all(['base','hair-bob','hair-bun','mantle'].map(async id=>[id,await Assets.load<Texture>(`/assets/doll-sw-r2/${id}.png`)] as const));if(disposed){a.destroy(true,{children:true});return;}textures.current=Object.fromEntries(entries);const d=new DollRenderer({});d.node.position.set(340,710);d.node.scale.set(.72);a.stage.addChild(d.node);doll.current=d;app.current=a;host.current!.appendChild(a.canvas);d.updateStaticSW(textures.current,'bob',true);})().catch(e=>setError(String(e)));return()=>{disposed=true;if(app.current){app.current.destroy(true,{children:true});app.current=undefined;}};},[]);
 useEffect(()=>{if(textures.current)doll.current?.updateStaticSW(textures.current,hair,mantle);},[hair,mantle]);
 return <main style={{padding:24,color:'#eee',background:'#18252b',minHeight:'100vh'}}><h1>左前 SW · 空闲单帧试装</h1><p>候选原画 · 单帧静态展示 · 发型与披肩估算归位，尚待视觉复核。其他方向、动画和武器未交付。</p><label>发型 <select aria-label="SW发型" value={hair} onChange={e=>setHair(e.target.value as typeof hair)}><option value="bob">短发</option><option value="bun">盘发</option><option value="none">无发型</option></select></label><label><input type="checkbox" checked={mantle} onChange={e=>setMantle(e.target.checked)}/>披肩</label>{error&&<p role="alert">{error}</p>}<div ref={host} aria-label="SW Pixi 单帧试装"/></main>;
}
