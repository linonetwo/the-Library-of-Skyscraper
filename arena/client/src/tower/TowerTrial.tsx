import {useEffect,useRef,useState} from 'react';
import {StudyGL} from './studyGL';
import {studyMesh} from './studyMesh';
import {studyPortrait} from './studyPortrait';
import {scenePoint,type TowerStudyDTO} from './studyTypes';
import type {Point3Milli,TowerMap} from './mapTypes';
import {serverUrl} from '../serverConnection';
import './towerStudy.css';
type Slot={id:string;name:string;point:Point3Milli;floorId:string};
type Snapshot={schema:string;mapInstanceId:string;geometryHash:string;knownGeometry:TowerMap;knownSlots:Slot[];actors:{id:string;pose:{point:Point3Milli}}[];connectors:{id:string;path:{id:string;from:Point3Milli;to:Point3Milli;supportId:string;widthMm?:number;thicknessMm?:number}[]}[];task:{phase:string}};
const base='/api/training/tower-m1a/sessions';
export default function TowerTrial(){
 const canvas=useRef<HTMLCanvasElement>(null), renderer=useRef<StudyGL>();
 const credentials=useRef<{sessionId:string;actorId:string;token:string}>();
 const [snapshot,setSnapshot]=useState<Snapshot>(),[error,setError]=useState(''),[mode,setMode]=useState<'near'|'room'|'atlas'>('room');
 useEffect(()=>{let active=true;let scene:StudyGL|undefined;
  Promise.all([fetch(serverUrl(base),{method:'POST'}).then(async r=>{if(!r.ok)throw Error(`创建私局失败 ${r.status}`);return r.json()}),studyPortrait()]).then(([session,portrait])=>{if(!active)return;credentials.current=session;setSnapshot(session.snapshot);scene=new StudyGL(canvas.current!,portrait);renderer.current=scene;}).catch(e=>setError(String(e)));
  return()=>{active=false;scene?.destroy();};
 },[]);
 useEffect(()=>{const c=credentials.current;if(!c)return;const id=setInterval(()=>fetch(serverUrl(`${base}/${c.sessionId}/state`),{headers:{Authorization:`Bearer ${c.token}`}}).then(r=>r.ok?r.json():null).then(s=>{if(s)setSnapshot(s)}).catch(()=>{}),250);return()=>clearInterval(id)},[snapshot?.mapInstanceId]);
 useEffect(()=>{if(!snapshot||!renderer.current||!canvas.current)return;const actor=snapshot.actors[0];if(!actor)return;const p=scenePoint(actor.pose.point);const dto={kind:'towerStudy',viewScope:'public-fixture',mapInstanceId:snapshot.mapInstanceId,geometryHash:snapshot.geometryHash,map:snapshot.knownGeometry,subjectPoses:snapshot.actors.map(a=>({id:a.id,roomId:'',surfaceId:'',point:a.pose.point}))} as TowerStudyDTO;const batches=studyMesh(dto,new Set(),undefined,snapshot.connectors);const draw=()=>renderer.current?.render(batches,{x:mode==='atlas'?32:p.x,y:mode==='atlas'?720:p.y,scale:mode==='near'?1.25:mode==='room'?.75:.38},false);draw();const observer=new ResizeObserver(draw);observer.observe(canvas.current);return()=>observer.disconnect()},[snapshot,mode]);
 async function command(type:'moveTo'|'interact',slotId:string){const c=credentials.current;if(!c)return;try{const r=await fetch(serverUrl(`${base}/${c.sessionId}/operations`),{method:'POST',headers:{'Content-Type':'application/json',Authorization:`Bearer ${c.token}`},body:JSON.stringify({type,slotId,actorId:c.actorId,clientCommandId:crypto.randomUUID()})});if(!r.ok)throw Error(`操作失败 ${r.status}: ${await r.text()}`);setSnapshot(await r.json());setError('')}catch(e){setError(String(e))}}
 return <main className="tower-study tower-trial"><header><a href="/">← 返回大厅</a><strong>天井 · 私人训练诊断</strong><span>实时几何诊断 · 未完成美术 · {snapshot?.task.phase}</span></header><nav><button onClick={()=>setMode('near')} aria-pressed={mode==='near'}>近察</button><button onClick={()=>setMode('room')} aria-pressed={mode==='room'}>房域</button><button onClick={()=>setMode('atlas')} aria-pressed={mode==='atlas'}>楼层图册</button></nav><div className="tower-study-stage"><canvas ref={canvas} aria-label="私人训练实时场景"/><aside><strong>路线目的地</strong>{snapshot?.knownSlots.map(s=><button key={s.id} onClick={()=>command('moveTo',s.id)}>{s.floorId} · {s.name||s.id}</button>)}<button onClick={()=>command('interact','bridge-center')}>桥心取签</button><button onClick={()=>command('interact','objective')}>书台交签</button>{error&&<output role="alert">{error}</output>}</aside></div></main>
}
