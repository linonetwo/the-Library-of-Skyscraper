import {r2Directions,r2DirectionMetadata,initialR2Direction,initialR2Coat,supportsR2Coats} from "./r2Directions";
import {loadSwRevision} from "./swDollRevision";
import {loadR3Preview} from "./r3Preview";
import { useEffect, useState } from "react";
import MapCanvas from "./MapCanvas";
import { project } from "./isoGeometry";
import { cameraSampleWorld } from "./cameraSampleWorld";
import { animationLayers, type DollAppearance } from "./walkLayers";
import { loadSampleDefinition, loadSampleLayers } from "./sampleAssets";
import type { Clip } from "./animationCatalog";
import { clipDuration } from "./animationTiming";
import type { SampleStudy } from "./sampleAssets";
const tickMs = 1;
const swRevision = new URLSearchParams(window.location.search).get("dollRevision") === "r2";
const r3Revision = new URLSearchParams(window.location.search).get("dollRevision") === "r3";
const labels: Partial<Record<Clip, string>> = {
  idle: "呼吸待机",
  walk: "行走",
  attack: "普通攻击（空手手势候选）",
  hit: "受击",
  down: "倒地",
};
const speed = 1.5;
/** Independent art prototype, sharing the real scene, doll sprites and motion resolver. */
export default function CameraSample() {
  const [r3Hair,setR3Hair]=useState(()=>new URLSearchParams(location.search).get("hair")==="1"?1:0);
  const [r3Top,setR3Top]=useState(()=>new URLSearchParams(location.search).get("top")==="1"?1:0);
  const [r3Zoom,setR3Zoom]=useState(1);
  const setR3Choice=(kind:"hair"|"top",value:number)=>{const url=new URL(location.href);url.searchParams.set(kind,String(value));history.replaceState(null,"",url);if(kind==="hair")setR3Hair(value);else setR3Top(value);};
  const [coat,setCoat]=useState<"ink"|"field">(()=>initialR2Coat(window.location.search));
  const [variant, setVariant] = useState<"four" | "sixteen">("sixteen");
  const [direction, setDirection] = useState<"NE" | import("./r2Directions").R2Direction>(()=>initialR2Direction(window.location.search));
  const [outfit, setOutfit] = useState<DollAppearance["outfit"]>(swRevision?"scholar":"none");
  const [hair, setHair] = useState<DollAppearance["hair"]>(swRevision?"ivory":"none");
  const [weapon, setWeapon] = useState(false),
    [cargo, setCargo] = useState(false),
    [walk, setWalk] = useState(!(swRevision || r3Revision));
  const [action, setAction] = useState<Clip>(swRevision || r3Revision?"idle":"walk");
  const [tick, setTick] = useState(0),
    [moving, setMoving] = useState(false);
  const [loaded, setLoaded] = useState<{
    variant: string;
    study: SampleStudy;
    action: Clip;
    appearance: DollAppearance;
  }>();
  const [error, setError] = useState("");
  useEffect(() => {
    let disposed = false;
    void loadSampleDefinition(variant)
      .then(async (study) => {
        if(swRevision) await Promise.all(r2Directions.map(loadSwRevision));
        if(r3Revision) await loadR3Preview();
        const appearance = { outfit, hair, weapon };
        await loadSampleLayers(study, appearance, cargo, action);
        if (!disposed) setLoaded({ variant, study, action, appearance });
      })
      .catch((cause) => {
        if (!disposed) setError(String(cause));
      });
    return () => {
      disposed = true;
    };
  }, [variant, outfit, hair, weapon, cargo, action]);
  const length = loaded?.study.routeLength ?? 12;
  const active = loaded?.study.set.clips[loaded.action];
  const nativeDuration = active ? clipDuration(active.timing) : 8000;
  const totalTicks =
    loaded?.action === "walk"
      ? (length / speed) * 1000
      : active?.timing.playback === "loop"
        ? Infinity
        : nativeDuration;
  useEffect(() => {
    if (!moving) return;
    const start = performance.now() - tick * tickMs;
    const timer = setInterval(() => {
      const next = Math.min(
        totalTicks,
        Math.floor((performance.now() - start) / tickMs),
      );
      setTick(next);
      if (next >= totalTicks) setMoving(false);
    }, 16);
    return () => clearInterval(timer);
  }, [moving, totalTicks]);
  if (error) return <p>{error}</p>;
  if (!loaded || loaded.variant !== variant) return <p>加载独立动作候选…</p>;
  const study = loaded.study;
  const actualAction = loaded.action;
  const registration = study.set.clips[actualAction]!;
  const distance =
    actualAction === "walk"
      ? Math.min(length, ((tick * tickMs) / 1000) * speed)
      : 0;
  const snapshot = cameraSampleWorld({
    variant,
    action: actualAction,
    durationMs: nativeDuration,
    tickMs,
    direction,
    tick,
    moving,
    distance,
    length,
    cargo,
    ...loaded.appearance,
  });

  return (
    <div className="map-shell">
      <MapCanvas
        key={variant}
        snapshot={snapshot}
        fixedCamera={{ center: project(0, length / 2), scale: r3Revision ? r3Zoom : 1 }}
        samplePose={swRevision && (moving || actualAction !== "idle") ? undefined : direction}
        assetSet={study.set}
        dollAppearance={{...loaded.appearance,r2Coat:coat}}
        sampleWalk={actualAction === "walk" && walk && tick < totalTicks}
        selected="camera-pose"
        selectedRoom={null}
        zoom={r3Revision?r3Zoom:1}
        showRoutes
        onSelect={() => {}}
        onRoom={() => {}}
      />
      <div
        className="game-top"
        style={{ zIndex: 30, flexWrap: "wrap", justifyContent: "flex-start" }}
      >
        {r3Revision ? <><strong>R3 左前 SW 静止候选 · 非正式对局</strong><label>发型 <select aria-label="R3地图发型" value={r3Hair} onChange={e=>setR3Choice("hair",+e.target.value)}><option value={0}>短发</option><option value={1}>侧马尾</option></select></label><label>上衣 <select aria-label="R3地图上衣" value={r3Top} onChange={e=>setR3Choice("top",+e.target.value)}><option value={0}>水手上衣</option><option value={1}>青绿交领</option></select></label><label>机位 <select aria-label="R3地图机位" value={r3Zoom} onChange={e=>setR3Zoom(+e.target.value)}><option value={1}>正常</option><option value={2}>近察</option></select></label><a href={`/animation-lab?doll=r3&hair=${r3Hair}&top=${r3Top}`}>返回试衣</a></> : <>
        <label>上衣 <select aria-label="R2样板上衣" disabled={!swRevision||!supportsR2Coats(direction)} value={supportsR2Coats(direction)?coat:"legacy"} onChange={e=>setCoat(e.target.value as typeof coat)}>{!supportsR2Coats(direction)&&<option value="legacy">旧款上衣</option>}<option value="ink">墨衣</option><option value="field">行装</option></select></label><label>预览方向 <select aria-label="R2预览方向" value={direction} onChange={e=>{setMoving(false);setDirection(e.target.value as typeof direction);}}>{r2Directions.map(d=><option key={d} value={d}>{r2DirectionMetadata[d].name}</option>)}<option value="NE">右后 NE（旧样板）</option></select></label><strong>相机样板 · 动作候选（未批准）{swRevision&&` · R2仅${r2Directions.join("/")}静止空闲/无武器；其他姿态沿用旧样板`}</strong>
        <label>
          步态样板{" "}
          <select
            aria-label="步态样板"
            value={variant}
            onChange={(e) => {
              setMoving(false);
              setTick(0);
              setOutfit("none");
              setHair("none");
              setWeapon(false);
              setAction("walk");
              setVariant(e.target.value as typeof variant);
            }}
          >
            <option value="sixteen">16相 · 45ms</option>
            <option value="four">历史4相 · 125ms</option>
          </select>
        </label>
        <label>
          动作{" "}
          <select
            aria-label="样板动作"
            value={action}
            onChange={(e) => {
              setMoving(false);
              setTick(0);
              setAction(e.target.value as Clip);
            }}
          >
            {Object.keys(study.set.clips).map((key) => (
              <option key={key} value={key}>
                {labels[key as Clip] ?? key}
              </option>
            ))}
          </select>
        </label>
        <label>
          衣装{" "}
          <select
            aria-label="样板衣装"
            value={outfit}
            onChange={(e) => setOutfit(e.target.value as typeof outfit)}
          >
            <option value="none">裸模</option>
            <option value="scholar">学者</option>
            {variant === "sixteen" && <option value="warden">守卫长袖</option>}
          </select>
        </label>
        <label>
          发型{" "}
          <select
            aria-label="样板发型"
            value={hair}
            onChange={(e) => setHair(e.target.value as typeof hair)}
          >
            <option value="none">裸头</option>
            <option value="ivory">象牙白短发</option>
            {variant === "sixteen" && (
              <option value="midnight">午夜束发</option>
            )}
          </select>
        </label>
        {variant === "sixteen" && (
          <label>
            <input
              type="checkbox"
              checked={weapon}
              onChange={(e) => setWeapon(e.target.checked)}
            />
            法杖（握持手互斥）
          </label>
        )}
        <label>
          <input
            type="checkbox"
            checked={walk}
            onChange={(e) => setWalk(e.target.checked)}
          />
          步态相位
        </label>
        <label>
          <input
            type="checkbox"
            checked={cargo}
            onChange={(e) => setCargo(e.target.checked)}
          />
          挂包（手持待制）
        </label>
        <button
          onClick={() => {
            setMoving(false);
            setTick(0);
            setDirection((d) => (d === "NE" ? "SW" : "NE"));
          }}
        >
          {direction} 切换
        </button>
        <button
          onClick={() => {
            if (!moving && tick >= totalTicks) setTick(0);
            setMoving(!moving);
          }}
        >
          {moving
            ? "暂停"
            : actualAction === "walk"
              ? `沿${length}格道移动1.5格/秒`
              : "播放动作"}
        </button>
        <button
          onClick={() => {
            setTick(0);
            setMoving(false);
          }}
        >
          复位
        </button>
        <span>
          45° / 30° · scale 1 ·{" "}
          {actualAction === "walk"
            ? `${length / speed}秒`
            : `${nativeDuration}ms`}{" "}
          · {registration.timing.frameCount}相 ·{" "}
          {Math.round(study.decodedBytes / 1024)}KiB全层decoded · 动态未接受
        </span>
        <label>
          模拟时间{" "}
          <input
            aria-label="样板模拟时间"
            type="range"
            min={0}
            max={
              actualAction === "walk" ? (length / speed) * 1000 : nativeDuration
            }
            step={1}
            value={tick}
            onChange={(e) => {
              setMoving(false);
              setTick(Number(e.target.value));
            }}
          />
          {tick}ms
        </label>
        <a href="/">返回游戏</a>
      </>}
      </div>
    </div>
  );
}
