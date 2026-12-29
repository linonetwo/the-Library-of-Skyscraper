import {useRef,useState} from "react";
import {createRoot} from "react-dom/client";
import {Dice5,Download,Redo2,Undo2} from "lucide-react";
import {Viewport} from "./Viewport";
import {home} from "./plan";
import {useWalk} from "./Walk";
import {download,useDraft} from "./useDraft";
import {anchor, fittings, initial, scene, themes, zones, type Cell} from "./model";
import {hallNames} from "./furniture";
import "./layout.css";

function Editor(){
  const {draft,change,undo,repeat,load,map,error}=useDraft();
  const {seed,floor,center,radius,fill,recipe}=draft;
  const [selected,select]=useState<Cell>(center);
  const [view,setView]=useState(home);
  const file=useRef<HTMLInputElement>(null);
  const active=map?.rooms.find(r=>r.x===selected.x && r.y===selected.y)??map?.rooms[Math.floor(map.rooms.length/2)];
  const walk=useWalk(draft,map,active);
  const move=(x:number,y:number)=>{
    const next={x:center.x+x,y:center.y+y};
    change({center:next});select(next);
  };
  const coordinates=`F${floor} · ${center.x}, ${center.y}`;
  return <div className="layout">
    <header>
      <strong>书库 · 空间编辑</strong>
      <button aria-label="撤销" disabled={!undo} onClick={undo}><Undo2 size={17}/></button>
      <button aria-label="重做" disabled={!repeat} onClick={repeat}><Redo2 size={17}/></button>
      <input type="file" hidden ref={file} accept=".json" onChange={e=>{
        const f=e.currentTarget.files?.[0];if(f)void load(f);e.currentTarget.value="";
      }}/>
      <button onClick={()=>file.current?.click()}>导入</button>
      <button className="primary" disabled={!map} onClick={()=>download(`recipe-${seed}`,draft)}><Download size={16}/>导出配方</button>
      <button disabled={!map} onClick={()=>map && download(`scene-${seed}-F${floor}`,scene(map,fill))}>导出场景</button>
    </header>
    <main>
      {map && active && <Viewport map={map} active={active} fill={fill} select={select} view={view} set={setView} path={walk.path}
        focus={()=>move(active.x-center.x,active.y-center.y)}/>}
      {map && <div className="route">
        <button onClick={()=>walk.start(active?.id)}>{walk.origin?"重选起点":"从选中房间试走"}</button>
        {walk.origin && <><span>{walk.hint}</span><button onClick={()=>walk.start(undefined)}>结束</button></>}
      </div>}
      {error?<output role="alert">{error}</output>:!map && <output>正在生成 {coordinates}…</output>}
    </main>
    <aside>
      <section>
        <h2>开局配方</h2>
        <label>种子<input aria-label="种子" type="number" value={seed} min={0} max={4294967295}
          onChange={e=>change({seed:Number(e.target.value)})}/>
          <button onClick={()=>change({seed:crypto.getRandomValues(new Uint32Array(1))[0]})}><Dice5 size={16}/>换一局</button></label>
        <label>开局范围 <b>{2*recipe.startRadius+1} × {2*recipe.startRadius+1} 间</b>
          <input type="range" aria-label="开局范围" min="0" max="6" value={recipe.startRadius}
            onChange={e=>change({recipe:{...recipe,startRadius:+e.target.value}})}/></label>
        <div className="line">{Object.keys(themes).map(k=>{
          const on=recipe.kinds.includes(k);
          return <button key={k} aria-pressed={on} disabled={on && recipe.kinds.length===1}
            onClick={()=>change({recipe:{...recipe,kinds:on?recipe.kinds.filter(i=>i!==k):[...recipe.kinds,k]}})}>
            {hallNames[themes[k]]}</button>;
        })}</div>
        <label>房内模块上限 <b>{fill}</b><input type="range" min="0" max="4" value={fill} onChange={e=>change({fill:+e.target.value})}/></label>
        <label>额外桥廊 <b>{recipe.extraLinksPct??100}%</b>
          <input type="range" aria-label="额外桥廊" min="0" max="100" step="5" value={recipe.extraLinksPct??100}
            onChange={e=>change({recipe:{...recipe,extraLinksPct:+e.target.value}})}/></label>
        <p>固定房间随配方保留。其余房间从选中的用途生成，外围按坐标展开。</p>
      </section>
      <section>
        <h2>探索窗口　{coordinates}</h2>
        <div className="line">
          <select aria-label="楼层" value={floor} onChange={e=>change({floor:+e.target.value})}>
            {[0,1,2,3,4,5].map(n=><option key={n} value={n}>F{n}</option>)}
          </select>
          <select aria-label="预览范围" value={radius} onChange={e=>change({radius:+e.target.value})}>
            {[0,1,2,3,5,8].map(n=><option key={n} value={n}>{2*n+1} × {2*n+1}</option>)}
          </select>
          <button onClick={()=>{move(-center.x,-center.y);setView(home)}}>回原点</button>
        </div>
        <div className="line" style={{marginTop:8}}>
          {[[0,-1],[1,0],[0,1],[-1,0]].map(([x,y],i)=>
            <button key={i} onClick={()=>move(x*Math.max(1,2*radius),y*Math.max(1,2*radius))}>
              {["↗ −Y","↘ +X","↙ +Y","↖ −X"][i]}</button>)}
        </div>
        <p>点房间选中，拖动画布平移。沿箭头探索，每次保留一排相邻房间。</p>
      </section>
      {active && map && <section>
        <h2>{zones[active.zone].label} · {hallNames[themes[active.kind]]}　({active.x}, {active.y})</h2>
        <div className="line">
          <select aria-label="指定房间用途" value={active.kind} onChange={e=>change(anchor(draft,active,e.target.value))}>
            {Object.entries(themes).map(([k,v])=><option key={k} value={k}>{hallNames[v]}</option>)}
          </select>
          <button onClick={()=>change(anchor(draft,active,active.zone==="fixed"?undefined:active.kind))}>
            {active.zone==="fixed"?"解除固定":"固定此处"}</button>
        </div>
        <p>更换用途会固定此处。共 {fittings(active,fill).length} 件家具，{map.links.filter(l=>l.from===active.id||l.to===active.id).length} 条窗口内连接。</p>
      </section>}
      <section className="line">
        <button onClick={()=>{change(initial);select(initial.center)}}>恢复初始配方</button>
        <small>本机自动存稿</small>
      </section>
    </aside>
  </div>;
}
createRoot(document.getElementById("root")!).render(<Editor/>);
