import { mapRoomLinks, mapRoomCenter } from "./mapLayout";
import type { Snapshot } from "./types";
export function MapOverview({snapshot, mode, selectedRoom, onSelect, onEnter}: {snapshot: Snapshot | null; mode: "tactical" | "atlas"; selectedRoom: string | null; onSelect: (id: string) => void; onEnter: (id: string) => void}) {
  if (!snapshot) return <div className="map-overview">启程后可查看已知地图</div>;
  const links = mapRoomLinks(snapshot.rooms, snapshot.worldMap);
  const points = snapshot.rooms.map(room => ({room, ...mapRoomCenter(room, snapshot.worldMap)}));
  const minX = Math.min(...points.map(p=>p.x),0)-5, minY=Math.min(...points.map(p=>p.y),0)-5;
  const width=Math.max(...points.map(p=>p.x),0)-minX+5,height=Math.max(...points.map(p=>p.y),0)-minY+5;
  const threats = (id: string) => snapshot.enemies?.some(e=>e.roomId===id && e.hp>0) || (snapshot.rooms.find(r=>r.id===id)?.enemyHp ?? 0)>0;
  const goal = (id: string) => snapshot.tactics?.controlPoints.find(p=>p.roomId===id);
  const room = snapshot.rooms.find(r=>r.id===selectedRoom);
  return <div className="map-overview" data-map-mode={mode}>
    <header><strong>{mode === "atlas" ? "战略图册 · 房间网络" : "战术图 · 房间与路线"}</strong><small>F0 · 当前单层地图 · {snapshot.rooms.length} 房间 / {links.length} 通路</small></header>
    <svg role="img" aria-label={mode === "atlas" ? "已知房间拓扑" : "已知房间、路线与目标"} viewBox={`${minX} ${minY} ${width} ${height}`}>
      {links.map((link,i)=>{const a=points.find(p=>p.room.id===link.from),b=points.find(p=>p.room.id===link.to);return a&&b ? <polyline key={i} points={mode === "atlas" ? `${a.x},${a.y} ${b.x},${b.y}` : link.points.map(p=>`${p.x},${p.y}`).join(" ")} fill="none" stroke="#a88b57" strokeWidth=".25"/>:null;})}
      {points.map(({room:r,x,y})=><g key={r.id} role="button" data-room-id={r.id} tabIndex={0} aria-label={`查看${r.name}`} onClick={()=>onSelect(r.id)} onKeyDown={e=>{if(e.key==='Enter'||e.key===' '){e.preventDefault();onSelect(r.id);}}} style={{cursor:"pointer"}}>
        {mode === "atlas" ? <rect x={x-2.8} y={y-1.2} width={5.6} height={2.4} rx=".8" fill={r.id===selectedRoom?'#d8b56f':'#274e4b'} stroke="#d8b56f" strokeWidth=".2"/> : <rect x={x-2.4} y={y-2.4} width={4.8} height={4.8} rx=".4" fill={r.id===selectedRoom?'#806a40':'#274e4b'} stroke="#a88b57" strokeWidth=".15"/>}
        <text x={x} y={y+.3} textAnchor="middle" fill={mode === "atlas" && r.id===selectedRoom ? "#132b2c" : "#fff2d2"} fontSize=".85">{r.name}</text>
        {mode === "tactical" && <text x={x} y={y+1.5} textAnchor="middle" fill="#ddc28a" fontSize=".65">{threats(r.id)?'威胁 ':''}{goal(r.id)?'控制点 ':r.kind==='catalog'?'编目目标 ':''}{r.resources>0?`资源 ${r.resources}`:''}</text>}
        {mode === "tactical" && snapshot.actors.filter(a=>a.roomId===r.id).map((a,i)=><circle key={a.id} cx={x-1.5+i*.55} cy={y-1.5} r=".18" fill="#98d9c4"><title>{a.id} · {a.hp}/{a.maxHp}</title></circle>)}
      </g>)}
    </svg>
    <footer>{room ? <><strong>{room.name}</strong><span>{room.resources} 资源 · {threats(room.id)?'已知威胁':'暂无已知威胁'}</span>{goal(room.id) && <span>控制 {goal(room.id)!.progressTicks}/{goal(room.id)!.requiredTicks}{goal(room.id)!.contested ? " · 争夺中" : ""}</span>}<button onClick={()=>onEnter(room.id)}>进入此房间实景</button></> : <span>{mode==='atlas'?'选择房间进入战术图':'选择房间查看目标并进入实景'}</span>}</footer>
  </div>;
}
