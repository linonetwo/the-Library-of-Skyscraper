import { useEffect, useId, useRef, useState } from "react";
import MapCanvas from "./MapCanvas";
import type { MapProps } from "./mapScene";
import { MapOverview } from "./MapOverview";
import RoomPopup from "./RoomPopup";
import type { Room } from "./types";
import "./cameraMap.css";

const mobileTacticalDetails = ".game-hud > .tactical-bar details";
const compactHUD = () => window.matchMedia("(max-width:700px)").matches;

type View = "scene" | "tactical" | "atlas";
export default function CameraMap(props: MapProps & { dossierRoom?: Room | null }) {
  const host = useRef<HTMLDivElement>(null);
  const [view, setView] = useState<View>("scene");
  const [zoomAnchor, setZoomAnchor] = useState<MapProps["zoomAnchor"]>();
  const [zoom, setZoom] = useState(112 / 128);
  const near = view === "scene" && zoom >= 160 / 128;
  const dossier = view === "scene" && !props.suspended ? props.dossierRoom : null;
  const [expanded, setExpanded] = useState(false);
  const roomLabel = useRef<HTMLButtonElement>(null);
  const dossierId = useId();
  useEffect(() => setExpanded(false), [near, dossier?.id]);
  const collapse = () => { setExpanded(false); roomLabel.current?.focus(); };
  const expand = () => {
    if (compactHUD()) {
      const details = document.querySelector<HTMLDetailsElement>(mobileTacticalDetails);
      if (details) details.open = false;
    }
    setExpanded(true);
  };
  useEffect(() => {
    if (!expanded) return;
    const onToggle = (event: Event) => {
      const target = event.target;
      if (compactHUD() && target instanceof HTMLDetailsElement &&
          target.open && target.matches(mobileTacticalDetails)) setExpanded(false);
    };
    document.addEventListener("toggle", onToggle, true);
    return () => document.removeEventListener("toggle", onToggle, true);
  }, [expanded]);
  const [focus, setFocus] = useState<MapProps["focusIntent"]>();
  useEffect(() => {
    const intent = props.focusIntent;
    if (!intent) return;
    if (intent.kind === "overview") {setView("tactical"); return;}
    setFocus(intent);
    setView("scene");
  }, [props.focusIntent]);
  const [room, setRoom] = useState<string | null>(null);
  useEffect(() => {
    if (!props.focusIntent && props.snapshot?.actors[0]) setFocus({kind:"actor",id:props.snapshot.actors[0].id,revision:Date.now()});
  }, [props.snapshot?.sessionId]);
  const [returnView, setReturnView] = useState<View>("scene");
  const open = (next: View) => { if (view === "scene") setReturnView("scene"); setView(next); };
  const enter = (id: string) => {
    setRoom(id); props.onRoom(id); setZoom(72 / 128);
    setFocus({ kind: "room", id, revision: Date.now() }); setView("scene");
  };
  const wheel = (delta: number) => {
    if (view === "atlas") { if (delta < 0) setView("tactical"); return; }
    if (view === "tactical") { setView(delta > 0 ? "atlas" : "scene"); return; }
    const next = Math.max(48 / 128, Math.min(192 / 128, zoom * Math.exp(-delta * .0015)));
    if (delta > 0 && zoom <= 48 / 128) open("tactical"); else setZoom(next);
  };
  useEffect(() => {
    const element = host.current!;
    const handle = (event: WheelEvent) => {event.preventDefault();event.stopPropagation();const rect=element.getBoundingClientRect();setZoomAnchor({x:event.clientX-rect.left,y:event.clientY-rect.top,revision:performance.now()});wheel(event.deltaY);};
    element.addEventListener("wheel",handle,{capture:true,passive:false});
    return () => element.removeEventListener("wheel",handle,true);
  }, [view, zoom]);
  return <div ref={host} className="camera-map" tabIndex={0} aria-label="战场镜头，按加减号缩放" onKeyDown={event => {if(event.key === "+" || event.key === "=" || event.key === "-"){event.preventDefault();wheel(event.key === "-" ? 120 : -120);}}}>
    <div className="camera-scene" style={{ visibility: view === "scene" ? "visible" : "hidden" }}>
      <MapCanvas {...props} hideOverviewControl zoom={zoom} zoomAnchor={zoomAnchor} focusIntent={focus ?? (props.focusIntent?.kind === "overview" ? undefined : props.focusIntent)} suspended={props.suspended || view !== "scene"} />
    </div>
    {view !== "scene" && <MapOverview snapshot={props.snapshot} mode={view} selectedRoom={room ?? props.selectedRoom} onSelect={id => {setRoom(id); if(view === "atlas") setView("tactical");}} onEnter={enter} />}
    <nav className="camera-toolbar" aria-label="镜头与地图">
      <div>{[["近察",160],["交战",112],["房域",72]].map(([label, pixels]) => <button key={label} aria-pressed={view === "scene" && zoom === Number(pixels)/128} onClick={() => {setZoom(Number(pixels)/128);setView("scene");}}>{label}</button>)}</div>
      <div><button aria-pressed={view === "tactical"} onClick={() => open("tactical")}>战术图</button><button aria-pressed={view === "atlas"} onClick={() => open("atlas")}>战略图册</button></div>
      {view === "scene" ? <span>{Math.round(zoom * 100)}% · {Math.round(zoom * 128)}px/格</span> : <button onClick={() => setView(returnView)}>返回原镜头</button>}
      {near && dossier && <button
        className="camera-room-label"
        ref={roomLabel}
        aria-expanded={expanded}
        aria-controls={expanded ? dossierId : undefined}
        onClick={() => expanded ? collapse() : expand()}
      >房间档案 · {dossier.name}</button>}
    </nav>
    {dossier && (!near || expanded) && <RoomPopup
      room={dossier}
      id={near ? dossierId : undefined}
      onClose={near ? collapse : undefined}
    />}
  </div>;
}
