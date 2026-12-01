import {useEffect,useRef,useState} from 'react';
import {StudyGL} from './studyGL';
import {studyMesh} from './studyMesh';
import {studyPortrait} from './studyPortrait';
import {scenePoint,type StudyCamera,type TowerStudyDTO} from './studyTypes';
import {screenRay,traceGeometry} from './worldGeometry';
import {serverUrl} from '../serverConnection';
import './towerStudy.css';
export default function TowerStudy(){
 const canvas=useRef<HTMLCanvasElement>(null),renderer=useRef<StudyGL|undefined>(undefined);
 const [dto,setDTO]=useState<TowerStudyDTO>(),[error,setError]=useState(''),[cut,setCut]=useState(false),[reverse,setReverse]=useState(false),[allPoses,setAllPoses]=useState(false),[scale,setScale]=useState(112/128),[center,setCenter]=useState({x:32,y:720}),[pick,setPick]=useState('尚未点选'),[probes,setProbes]=useState<{id:string;geometryFirst:string|null;gpuFoot:string|null}[]>([]);
 const camera:StudyCamera={...center,scale};
 useEffect(()=>{let disposed=false;let scene:StudyGL|undefined;
  Promise.all([fetch(serverUrl('/api/studies/tower/well-m0')).then(async r=>{if(!r.ok)throw new Error(`公开试验不可用（HTTP ${r.status}），需服务端启用 ARENA_TOWER_STUDY`);const d=await r.json() as TowerStudyDTO;if(d.kind!=='towerStudy'||d.viewScope!=='public-fixture')throw new Error('非公开试验DTO');return d;}),studyPortrait()]).then(([data,portrait])=>{if(disposed)return;scene=new StudyGL(canvas.current!,portrait);renderer.current=scene;setDTO(data);}).catch(e=>{if(!disposed)setError(String(e));});
  return()=>{disposed=true;renderer.current=undefined;scene?.destroy();};
 },[]);
 useEffect(()=>{const scene=renderer.current,element=canvas.current;if(!scene||!dto||!element)return;
  const omitted=new Set(cut?['F1/bridge']:[]),batches=studyMesh(dto,omitted,allPoses?undefined:new Set(['A','B']));
  const draw=()=>{scene.render(batches,camera,reverse);const rect=element.getBoundingClientRect();const probes=dto.subjectPoses.map(p=>{const s=scenePoint(p.point),x=rect.width/2+(s.x-camera.x)*scale,y=rect.height/2+(s.y-camera.y)*scale;const ray=screenRay(s.x,s.y,16000);return {id:p.id,point:p.point,scene:s,canvas:{x,y},gpuFoot:scene.pick(x,y),gpuHead:scene.pick(x,y-95*scale),geometryFirst:traceGeometry(dto.map,ray,1,omitted)[0]?.id??null};});setProbes(probes.filter(p=>p.id==='A'||p.id==='B'));element.dataset.study=JSON.stringify({mapInstanceId:dto.mapInstanceId,geometryHash:dto.geometryHash,viewScope:dto.viewScope,displayMode:allPoses?'all-poses':'AB',sourcePoseCount:dto.subjectPoses.length,cutSet:[...omitted],probes});};
  draw();const resize=new ResizeObserver(draw);resize.observe(element);return()=>resize.disconnect();
 },[dto,cut,reverse,scale,center,allPoses]);
 const inspect=(x:number,y:number)=>{if(!dto||!canvas.current||!renderer.current)return;const rect=canvas.current.getBoundingClientRect(),sx=(x-rect.width/2)/scale+center.x,sy=(y-rect.height/2)/scale+center.y;const first=traceGeometry(dto.map,screenRay(sx,sy,16000),1,new Set(cut?['F1/bridge']:[]))[0];setPick(`像素命中 ${renderer.current.pick(x,y)??'虚空'} · 足点几何 ${first?.id??'虚空'}`);};
 return <main className="tower-study"><header><a href="/">← 返回大厅</a><strong>天井剖视试验 · M2a / M0.1</strong><span>公开静态 QA fixture · 程序材质／无动态影 · 非赛局／非行走</span></header>
 <nav aria-label="天井试验镜头"><button aria-pressed={!allPoses} onClick={()=>setAllPoses(false)}>A/B 对照</button><button aria-pressed={allPoses} onClick={()=>setAllPoses(true)}>全部站位</button>{[["近察",160],["交战",112],["房域",72]].map(([label,p])=><button key={label} aria-pressed={scale===Number(p)/128} onClick={()=>setScale(Number(p)/128)}>{label}</button>)}<button aria-pressed={cut} onClick={()=>setCut(!cut)}>{cut?'恢复 F1 桥':'仅剖 F1 桥'}</button><button aria-pressed={reverse} onClick={()=>setReverse(!reverse)}>反转提交顺序</button><button onClick={()=>setCenter({x:32,y:720})}>井口同机位</button></nav>
 {error?<p role="alert">{error}</p>:<div className="tower-study-stage"><canvas ref={canvas} aria-label="GPU 深度天井试验" onClick={e=>{const r=e.currentTarget.getBoundingClientRect();inspect(e.clientX-r.left,e.clientY-r.top);}}/><aside><strong>WebGL2 · DEPTH_TEST / LESS</strong><span>{Math.round(scale*128)} px/格 · {cut?'cutSet = F1/bridge · 桥上人偶保留原站位参考':'cutSet = ∅'}</span><span>A 左侧桥下 · B 右侧井洞</span>{probes.map(p=><span key={p.id}>{p.id} 足点几何 {p.geometryFirst} · 轮廓 {p.gpuFoot}</span>)}<output>{pick}</output></aside></div>}
 <footer>{dto?<><span>实例 {dto.mapInstanceId}</span><code>geometryHash {dto.geometryHash}</code></>:!error&&<span>正在读取公开试验几何与注册人偶…</span>}</footer></main>;
}
