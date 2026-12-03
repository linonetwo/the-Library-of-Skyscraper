import type {Appearance} from "./types";
import {prepareEmbeddedWardrobe} from "./embeddedWardrobeCanvas";
import {r2Directions,r2DirectionMetadata,initialR2Direction,initialR2Coat,supportsR2Coats} from "./r2Directions";
import {loadSwRevision,type R2Direction} from "./swDollRevision";
import {useEffect,useRef,useState} from 'react';
import {Application} from 'pixi.js';
import {DollRenderer} from './DollRenderer';
export default function SwDollLab({embedded=false,initialAppearance,onDraftChange}:{embedded?:boolean;initialAppearance?:Appearance;onDraftChange?:(draft:Pick<Appearance,"top"|"mantle"|"hair">)=>void}={}){
 const host=useRef<HTMLDivElement>(null),doll=useRef<DollRenderer | undefined>(undefined),app=useRef<Application | undefined>(undefined),embeddedCanvas=useRef<HTMLCanvasElement | undefined>(undefined);
 const [coat,setCoat]=useState<"ink"|"field">(()=>initialAppearance?.top??initialR2Coat(window.location.search));
 const [initialized,setInitialized]=useState(false);
 const [direction,setDirection]=useState<R2Direction>(()=>initialR2Direction(window.location.search));
 const [hair,setHair]=useState<'bob'|'bun'|'none'>(initialAppearance?.hair==='midnight'?'bun':'bob'),[mantle,setMantle]=useState(initialAppearance?initialAppearance.mantle??initialAppearance.outfit==='scholar':true),[error,setError]=useState(''),[ready,setReady]=useState(false);
 useEffect(()=>{onDraftChange?.({top:coat,mantle,hair:hair==='bun'?'midnight':'ivory'});},[coat,mantle,hair,onDraftChange]);
 useEffect(()=>{if(embedded){const canvas=document.createElement("canvas");canvas.setAttribute("aria-label","角色方向试装画布");host.current!.appendChild(canvas);embeddedCanvas.current=canvas;setInitialized(true);return()=>{canvas.remove();embeddedCanvas.current=undefined;};}let disposed=false;const a=new Application();void(async()=>{
  await a.init({width:540,height:620,resolution:Math.min(window.devicePixelRatio||1,3),autoDensity:true,backgroundAlpha:0,antialias:true,autoStart:false});
  if(disposed){a.destroy(true,{children:true});return;}
  const d=new DollRenderer({});d.node.position.set(238,505);d.node.scale.set(1.15);a.stage.addChild(d.node);doll.current=d;app.current=a;host.current!.appendChild(a.canvas);a.canvas.setAttribute('aria-label','角色方向试装画布');setInitialized(true);
 })().catch(e=>{if(!disposed)setError(String(e));});return()=>{disposed=true;if(app.current){app.current.destroy(true,{children:true});app.current=undefined;}};},[]);
 useEffect(()=>{if(!initialized)return;let active=true;setReady(false);setError('');
 const draw=embedded?prepareEmbeddedWardrobe(embeddedCanvas.current!,direction,hair,mantle,coat):loadSwRevision(direction).then(t=>()=>{doll.current!.updateStaticSW(t,hair,mantle,1,coat);app.current?.render();});
 void draw.then(render=>{if(!active)return;render();if(host.current){host.current.dataset.renderedDirection=direction;host.current.dataset.renderedHair=hair;host.current.dataset.renderedMantle=String(mantle);host.current.dataset.renderedCoat=supportsR2Coats(direction)?coat:"legacy";}setReady(true);}).catch(e=>{if(active)setError(String(e));});return()=>{active=false;};},[initialized,embedded,direction,hair,mantle,coat]);

 return <main className={embedded?"wardrobe-preview-lab":undefined} style={{boxSizing:'border-box',padding:'22px 24px',color:'#40382e',background:'#eee9dc',minHeight:'100vh',fontFamily:'"Noto Serif SC",serif'}}>
  {!embedded&&<header style={{display:'flex',alignItems:'baseline',justifyContent:'space-between',maxWidth:1000,margin:'0 auto',borderBottom:'1px solid #b9ae98',paddingBottom:14}}><a href="/animation-lab" style={{color:'inherit',fontSize:13}}>← 动作工坊</a><span style={{fontSize:12,letterSpacing:4}}>书苑 · 衣冠</span><a href="/doll-candidate" style={{color:'inherit',fontSize:13}}>正面试装 →</a></header>}
  <section style={{maxWidth:760,margin:'22px auto 0',textAlign:'center'}}><h1 style={{fontWeight:400,fontSize:28,letterSpacing:7,margin:'0 0 6px'}}>行者试衣</h1><p style={{fontSize:12,color:'#817565',margin:'0 0 4px'}}>{r2DirectionMetadata[direction].name} · 静态原画</p>
  <div ref={host} data-testid="sw-doll-canvas" data-ready={ready?'true':'false'} aria-label="角色方向单帧试装" style={{width:'min(540px,100%)',margin:'0 auto',display:'flex',justifyContent:'center'}}/>
  <div className="wardrobe-preview-controls" style={{display:'flex',justifyContent:'center',alignItems:'center',gap:20,fontSize:14}}><label>方向 <select aria-label="R2试装方向" value={direction} onChange={e=>setDirection(e.target.value as R2Direction)}>{r2Directions.map(d=><option key={d} value={d}>{r2DirectionMetadata[d].name}</option>)}</select></label><label>上衣 <select aria-label="R2试装上衣" disabled={!supportsR2Coats(direction)} value={supportsR2Coats(direction)?coat:"legacy"} onChange={e=>setCoat(e.target.value as typeof coat)}>{!supportsR2Coats(direction)&&<option value="legacy">旧款上衣</option>}<option value="ink">墨衣</option><option value="field">行装</option></select>{!supportsR2Coats(direction)&&"（此方向待交付）"}</label><label>发式 <select aria-label="SW发型" aria-description="左前与右侧共用发式选择；保留旧测试名称" value={hair} onChange={e=>setHair(e.target.value as typeof hair)} style={{marginLeft:8,background:'transparent',color:'#40382e',border:'none',borderBottom:'1px solid #9b8c75',padding:6}}><option value="bob">短发</option><option value="bun">盘发</option>{!initialAppearance&&<option value="none">素首</option>}</select></label><label><input aria-label="SW披肩" aria-description="左前与右侧共用披肩选择；保留旧测试名称" type="checkbox" checked={mantle} onChange={e=>setMantle(e.target.checked)}/> 披肩</label></div>
  <p role="status" data-testid="sw-doll-status" style={{fontSize:11,color:'#817565',marginTop:18}}>{ready?'试装已就绪 · 单帧展示，动画与武器尚未交付':'正在铺展衣冠…'}</p>{error&&<p role="alert">{error}</p>}
  </section></main>;
}
