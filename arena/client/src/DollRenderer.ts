import { Container, Sprite, type Texture } from "pixi.js";
import { RegisteredCargo } from "./RegisteredCargo";
import { animationLayers, type DollAppearance } from "./walkLayers";
import type { Direction } from "./directions";
import {
  animationCatalog,
  type Clip,
  type RegisteredClip,
  type AnimationAction,
} from "./animationCatalog";
import type { RegisteredDollClip } from "./assetSetLoader";
import type { WorldAssets } from "./worldAssets";
import { registeredAnchorPoint, type DollAnchorName } from "./registeredAnchors";
export type DollTextures = Partial<Record<Clip, Record<string, Texture>>>;

/** One sprite pool consumes the same registered clip used by animation resolution. */
export class DollRenderer {
  readonly node = new Container();
  private sprites: Sprite[] = [];
  private key = "";
  private cargo?: RegisteredCargo;
  constructor(
    private textures: DollTextures,
    assets?: WorldAssets,
  ) {
    if (assets) this.cargo = new RegisteredCargo(this.node, assets);
  }
  /** Preview-only registered layers: identical source canvas and ground pivot. */
  updateR3Preview(textures:Record<string,Texture>, layers:string[], pivot:[number,number], scale=1) {
    this.key = "r3-preview/" + layers.join("/");
    while (this.sprites.length < layers.length) { const sprite = new Sprite(); this.node.addChild(sprite); this.sprites.push(sprite); }
    this.sprites.forEach((sprite,i) => {
      const id = layers[i]; sprite.visible = !!id;
      if (!id) return;
      sprite.texture = textures[id]; sprite.anchor.set(0);
      sprite.position.set(-pivot[0]*scale,-pivot[1]*scale); sprite.scale.set(scale);
    });
  }
  /** Explicit single-pose SW candidate; no animation or direction fallback. */
  updateStaticSW(textures: Record<string, Texture>, hair: "bob"|"bun"|"none", mantle: boolean, renderScale = 1, coat: "ink"|"field" = "ink") {
    this.key = "static-sw-r2";
    const body = textures.body && textures["coat-ink"] && textures["coat-field"] ? ["body",`coat-${coat}`] : ["base"];
    const layers = [...body.map(id=>({id,x:0,y:0,scale:1})),
      ...(mantle?[{id:"mantle",x:0,y:0,scale:1}]:[]),
      ...(hair!=="none"?[{id:`hair-${hair}`,x:0,y:0,scale:1}]:[])];
    while(this.sprites.length<layers.length){const sprite=new Sprite();this.node.addChild(sprite);this.sprites.push(sprite);}
    this.sprites.forEach((sprite,i)=>{const layer=layers[i];sprite.visible=!!layer;if(!layer)return;sprite.texture=textures[layer.id];sprite.anchor.set(0);sprite.position.set((layer.x-152)*renderScale,(layer.y-408)*renderScale);sprite.scale.set(layer.scale*renderScale);});
  }
  /** Query the same registered frame used by update; wardrobe never changes its canvas. */
  anchor(registered: RegisteredDollClip, direction: Direction, frame: number,
    name: DollAnchorName, foot: {x:number;y:number}, weapon: boolean) {
    if (!weapon && (name === "grip" || name === "staffTip")) return undefined;
    const pixel = registered.descriptor.anchorsByDirection?.[direction]?.[frame]?.[name];
    return pixel && registeredAnchorPoint(foot,pixel,registered.timing.groundPivot,registered.timing.renderScale??1);
  }
  update(
    action: Clip,
    frame: number,
    direction: Direction,
    appearance: DollAppearance,
    cargo: number,
    registered?: RegisteredDollClip,
  ) {
    const layers = animationLayers(
      "walk",
      appearance,
      registered?.descriptor.activeLayers,
      registered?.descriptor,
      direction,
    );
    const prefix = registered?.descriptor.clip.action ?? action;
    const suffix = `${direction}/${String(frame).padStart(2, "0")}`;
    const key = `${registered?.assetSetId ?? "legacy"}/${registered?.root ?? ""}/${prefix}/${suffix}/${layers.join("/")}`;
    if (key !== this.key) {
      this.key = key;
      while (this.sprites.length < layers.length) {
        const sprite = new Sprite();
        this.node.addChild(sprite);
        this.sprites.push(sprite);
      }
      this.sprites.forEach((sprite, index) => {
        sprite.visible = index < layers.length;
        if (!sprite.visible) return;
        sprite.position.set(0);
        sprite.texture = (registered?.textures ?? this.textures[action]!)[
          `${prefix}/${layers[index]}/${suffix}`
        ];
        const spec =
          registered?.timing ??
          (animationCatalog[action as AnimationAction] as RegisteredClip);
        sprite.anchor.set(
          spec.groundPivot[0] / sprite.texture.orig.width,
          spec.groundPivot[1] / sprite.texture.orig.height,
        );
        sprite.scale.set(spec.renderScale ?? 136 / sprite.texture.orig.height);
      });
    }
    this.cargo?.update(
      registered?.descriptor.activeLayers.some(layer => layer.startsWith("cargo-bundle")) ? undefined : registered?.rig,
      direction === "NE" || direction === "SW" ? direction : undefined,
      frame,
      cargo > 0,
      this.sprites.find(
        (s) => s.visible && s.texture.label?.includes("/body-front/"),
      ),
    );
    return this.sprites.filter((s) => s.visible).map((s) => s.texture.label);
  }
}
