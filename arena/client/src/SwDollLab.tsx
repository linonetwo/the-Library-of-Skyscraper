import {useEffect,useRef,useState} from 'react';
import {Application,Assets,type Texture} from 'pixi.js';
import {DollRenderer} from './DollRenderer';
export default function SwDollLab(){
 const host=useRef<HTMLDivElement>(null),doll=useRef<DollRenderer | undefined>(undefined),app=useRef<Application | undefined>(undefined),textures=useRef<Record<string,Texture> | undefined>(undefined);
 const [hair,setHair]=useState<'bob'|'bun'|'none'>('bob'),[mantle,setMantle]=useState(true),[error,setError]=useState(''),[ready,setReady]=useState(false);
 useEffect(()=>{let disposed=false;const a=new Application();void(async()=>{
  await a.init({width:540,height:620,resolution:Math.min(window.devicePixelRatio||1,3),autoDensity:true,backgroundAlpha:0,antialias:true,autoStart:false});
  const entries=await Promise.all(['base','hair-bob','hair-bun','mantle'].map(async id=>[id,await Assets.load<Texture>(`/assets/doll-sw-r2/${id}.png`)] as const));
  if(disposed){a.destroy(true,{children:true});return;}
  textures.current=Object.fromEntries(entries);const d=new DollRenderer({});d.node.position.set(238,505);d.node.scale.set(1.15);a.stage.addChild(d.node);doll.current=d;app.current=a;host.current!.appendChild(a.canvas);a.canvas.setAttribute('aria-label','左前角色试装画布');d.updateStaticSW(textures.current,'bob',true);a.render();setReady(true);
 })().catch(e=>{if(!disposed)setError(String(e));});return()=>{disposed=true;if(app.current){app.current.destroy(true,{children:true});app.current=undefined;}};},[]);
 useEffect(()=>{if(textures.current){doll.current?.updateStaticSW(textures.current,hair,mantle);app.current?.render();}},[hair,mantle]);
 return <main style={{boxSizing:'border-box',padding:'22px 24px',color:'#40382e',background:'#eee9dc',minHeight:'100vh',fontFamily:'"Noto Serif SC",serif'}}>
  <header style={{display:'flex',alignItems:'baseline',justifyContent:'space-between',maxWidth:1000,margin:'0 auto',borderBottom:'1px solid #b9ae98',paddingBottom:14}}><a href="/animation-lab" style={{color:'inherit',fontSize:13}}>← 动作工坊</a><span style={{fontSize:12,letterSpacing:4}}>书苑 · 衣冠</span><a href="/doll-candidate" style={{color:'inherit',fontSize:13}}>正面试装 →</a></header>
  <section style={{maxWidth:760,margin:'22px auto 0',textAlign:'center'}}><h1 style={{fontWeight:400,fontSize:28,letterSpacing:7,margin:'0 0 6px'}}>行者试衣</h1><p style={{fontSize:12,color:'#817565',margin:'0 0 4px'}}>左前 · 静态原画</p>
  <div ref={host} data-testid="sw-doll-canvas" data-ready={ready?'true':'false'} aria-label="SW Pixi 单帧试装" style={{width:'min(540px,100%)',margin:'0 auto',display:'flex',justifyContent:'center'}}/>
  <div style={{display:'flex',justifyContent:'center',alignItems:'center',gap:20,fontSize:14}}><label>发式 <select aria-label="SW发型" value={hair} onChange={e=>setHair(e.target.value as typeof hair)} style={{marginLeft:8,background:'transparent',color:'#40382e',border:'none',borderBottom:'1px solid #9b8c75',padding:6}}><option value="bob">短发</option><option value="bun">盘发</option><option value="none">素首</option></select></label><label><input aria-label="SW披肩" type="checkbox" checked={mantle} onChange={e=>setMantle(e.target.checked)}/> 披肩</label></div>
  <p role="status" data-testid="sw-doll-status" style={{fontSize:11,color:'#817565',marginTop:18}}>{ready?'试装已就绪 · 单帧展示，动画与武器尚未交付':'正在铺展衣冠…'}</p>{error&&<p role="alert">{error}</p>}
  </section></main>;
}
