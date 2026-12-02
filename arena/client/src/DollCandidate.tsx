import {useEffect,useState} from 'react';
import './styles/animation-lab.css';
type Manifest={version:1;action:'idle';direction:'S';canvas:{width:number;height:number};foot:{x:number;y:number};layers:{body:string;head:string;hair:Record<string,string>;outfit:Record<string,string>}};
export default function DollCandidate(){
 const [m,setM]=useState<Manifest>();const [error,setError]=useState('');const [hair,setHair]=useState('');const [outfit,setOutfit]=useState('');
 useEffect(()=>{fetch('/assets/doll-candidate/manifest.json').then(r=>{if(!r.ok)throw Error(`素材清单 ${r.status}`);return r.json() as Promise<Manifest>}).then(v=>{if(v.version!==1||v.action!=='idle'||v.direction!=='S')throw Error('不支持的方向或版本');setM(v);setHair(Object.keys(v.layers.hair)[0]);setOutfit(Object.keys(v.layers.outfit)[0])}).catch(e=>setError(String(e)))},[]);
 const img=(src:string,style:React.CSSProperties)=><img alt="" src={src} style={{position:'absolute',...style}} onError={()=>setError(`图层加载失败：${src}`)}/>;
 return <main className="lab"><a href="/animation-lab">← 返回纸娃娃工坊</a><header className="lab-heading"><small>CHARACTER ATELIER · STUDY</small><h1>正面试衣样板</h1><p>独立分层候选 · 正面站立 · 未接入战场方向</p></header>{error&&<p role="alert">{error}</p>}{m&&<div style={{display:'flex',gap:32,flexWrap:'wrap'}}><div aria-label="正面试衣预览" style={{position:'relative',width:360,height:520,background:'radial-gradient(ellipse,#53616a,#1b2b35)',borderRadius:16,overflow:'hidden'}}>
 {img(m.layers.body,{left:88,top:175,width:184,height:310})}
 <svg width="360" height="520" style={{position:'absolute',inset:0}} aria-hidden="true"><path d="M132 269 Q180 282 228 269 L239 344 Q180 358 121 344 Z" fill="#56324c" stroke="#dfbf99" strokeWidth="3"/><path d="M180 281 L180 349" stroke="#9d7383" strokeWidth="2"/></svg>
 {img(m.layers.outfit['马甲'],{left:104,top:175,width:152,height:172})}
 {outfit==='马甲与披肩'&&img(m.layers.outfit[outfit],{left:71,top:175,width:218,height:150})}
 {img(m.layers.head,{left:107,top:41,width:146,height:166})}
 {hair==='编发'?img(m.layers.hair[hair],{left:50,top:8,width:261,height:240}):img(m.layers.hair[hair],{left:65,top:20,width:230,height:197})}
 </div><section><h2>衣橱</h2><label>发型 <select aria-label="发型" value={hair} onChange={e=>setHair(e.target.value)}>{Object.keys(m.layers.hair).map(v=><option key={v}>{v}</option>)}</select></label><p><label>服装 <select aria-label="服装" value={outfit} onChange={e=>setOutfit(e.target.value)}>{Object.keys(m.layers.outfit).map(v=><option key={v}>{v}</option>)}</select></label></p><p>马甲为基础衣层，披肩可叠穿。裙装为临时适配图形。</p></section></div>}</main>;
}
