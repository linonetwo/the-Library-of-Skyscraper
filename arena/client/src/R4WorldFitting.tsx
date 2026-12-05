import { useMemo, useState } from "react";
import { Assets, type Texture } from "pixi.js";
import { arenaApi } from "./arenaApi";
import { project } from "./isoGeometry";
import MapCanvas from "./MapCanvas";
import type { Snapshot } from "./types";

const layerNames = ["lower", "hand-far", "hand-near", "coat", "face", "hair", "coat-alt", "hair-alt"] as const;
type LayerName = typeof layerNames[number];

let layerCache: Promise<Record<LayerName, Texture>> | undefined;
function preloadWardrobe() {
  return layerCache ??= Promise.all(layerNames.map(async layer => {
    const texture = await Assets.load<Texture>(`/assets/qa/r4/${layer}-registered.png`);
    texture.label = `qa/r4/${layer}`;
    return [layer, texture] as const;
  })).then(entries => Object.fromEntries(entries) as Record<LayerName, Texture>)
    .catch(error => { layerCache = undefined; throw error; });
}

export default function R4WorldFitting() {
  const [study, setStudy] = useState<{ snapshot: Snapshot; textures: Record<LayerName, Texture> }>();
  const [status, setStatus] = useState("");
  const [zoom, setZoom] = useState(1);
  const [fittingScale, setFittingScale] = useState(1);
  const [hideFacilityNames, setHideFacilityNames] = useState(false);
  const [altCoat, setAltCoat] = useState(false);
  const [altHair, setAltHair] = useState(false);
  const fittedTextures = useMemo(() => {
    const parts = study?.textures;
    if (!parts) return;
    return [parts.lower, parts["hand-far"], parts["hand-near"],
      parts[altCoat ? "coat-alt" : "coat"], parts.face, parts[altHair ? "hair-alt" : "hair"]];
  }, [study, altCoat, altHair]);
  const [byShelf, setByShelf] = useState(false);

  async function start() {
    setStatus("正在载入训练书库…");
    try {
      const session = await arenaApi.create("training");
      const [snapshot, textures] = await Promise.all([
        arenaApi.state(session),
        preloadWardrobe(),
      ]);
      if (!snapshot.worldMap || !snapshot.actors[0]?.worldPosition) {
        throw new Error("训练地图没有可试穿的角色。");
      }
      setStudy({ snapshot, textures });
      setStatus("");
    } catch (error) {
      setStatus(String(error));
    }
  }

  const source = study?.snapshot;
  const target = source?.actors[0];
  const shelf = source?.worldMap?.props?.find(prop =>
    prop.roomId === target?.roomId && prop.asset.startsWith("bookcase"),
  );
  const foot = byShelf && shelf
    ? { x: shelf.position.x - 0.35, y: shelf.position.y - 0.35 }
    : target?.worldPosition;
  const snapshot = source && target && foot ? {
    ...source, paused: true, tactics: undefined,
    actors: source.actors.map(actor => actor.id === target.id ? {
      ...actor, worldPosition: foot, state: "idle" as const, travel: null,
      actionCue: null, impactCue: null, motionDistanceMilli: 0,
      lastMoveDirection: { x: 0, y: 1 }, cargo: 0,
    } : actor),
  } : null;

  return <div className="map-shell">
    {snapshot && target && foot && fittedTextures && (
      <MapCanvas
        key={`${zoom}-${byShelf}-${hideFacilityNames}`}
        hideFacilityNames={hideFacilityNames}
        snapshot={snapshot}
        presentationPaused
        fitting={{ actorId: target.id, textures: fittedTextures, scale: fittingScale }}
        fixedCamera={{ center: project(foot.x, foot.y - 0.6), scale: zoom }}
        selected={null}
        selectedRoom={null}
        zoom={zoom}
        showRoutes={false}
        onSelect={() => {}}
        onRoom={() => {}}
      />
    )}
    <div className="game-top" style={{ zIndex: 30, flexWrap: "wrap", justifyContent: "flex-start" }}>
      <strong style={{ color: "#ffd598" }}>退稿 · 仅分件调试，不作美术预览</strong>
      {study ? <>
        <button onClick={() => setZoom(1.85)} aria-pressed={zoom === 1.85}>近景</button>
        <button onClick={() => setZoom(1)} aria-pressed={zoom === 1}>远景</button>
        <button onClick={() => setFittingScale(fittingScale === 1 ? 1.12 : 1)} aria-pressed={fittingScale === 1.12}>站姿 +12%</button>
        <button onClick={() => setHideFacilityNames(!hideFacilityNames)} aria-pressed={hideFacilityNames}>隐藏设施名称</button>
        <button onClick={() => setAltHair(!altHair)} aria-pressed={altHair}>备选发型</button>
        <button onClick={() => setAltCoat(!altCoat)} aria-pressed={altCoat}>备选外套</button>
        {shelf && <button onClick={() => setByShelf(!byShelf)} aria-pressed={byShelf}>书架遮挡</button>}
      </> : <button onClick={() => void start()} disabled={status === "正在载入训练书库…"}>打开分件调试</button>}
      {status && <span role="status">{status}</span>}
      <a href="/">返回游戏</a>
    </div>
  </div>;
}
