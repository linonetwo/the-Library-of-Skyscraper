import {InkShaderMesh} from './InkShaderMesh';
import {Assets,Container,Graphics,Sprite,type Texture} from 'pixi.js';
import type {AtlasDescriptor} from './assetSetLoader';
import {clipDuration,frameAt,type ClipTiming} from './animationTiming';
import {inkRelease} from './tacticalAnimation';
import {project} from './isoGeometry';
import type {Snapshot} from './types';
type InkDescriptor=Pick<AtlasDescriptor,'groundPivot'|'renderScale'|'layers'>&{clip:ClipTiming};
type ReleasePose={id:string;y?:number;worldPosition?:{x:number;y:number};staffTip?:{x:number;y:number};castReleaseTip?:{x:number;y:number}};
/** A separate ground atlas: its source already has the correct 2:1 ellipse. */
export async function loadGroundInk(){
 const root='/assets/iso-v070-combat-study/ink-fx';
 const response=await fetch(root+'/atlas-budget.json');
 if(!response.ok)throw new Error(`墨印资源 ${response.status}`);
 const descriptor:InkDescriptor=await response.json();
 const sheets=await Promise.all(descriptor.layers.filter(layer=>layer.active).flatMap(layer=>layer.pages.map(page=>Assets.load(root+'/'+page.json))));
 return {descriptor,textures:Object.assign({},...sheets.map(sheet=>sheet.textures)) as Record<string,Texture>};
}
export class GroundInkEffects{
 private shaderEnabled=new URLSearchParams(window.location.search).get('fx')==='shader';
 private shaderNodes=new Map<string,InkShaderMesh>();
 private nodes=new Map<number,{node:Container;ink:Sprite;ray:Graphics}>();
 constructor(private parent:Container,private assets:Awaited<ReturnType<typeof loadGroundInk>>,private entityLayer:Container=parent){}
 destroy(){for(const view of this.shaderNodes.values())view.destroy();this.shaderNodes.clear();}
 update(snapshot:Snapshot,simTimeMs:number,poses:readonly ReleasePose[]){
  if(this.shaderEnabled)return this.updateShader(snapshot,simTimeMs,poses);
  const visible=new Set<number>(),report:{eventId:number;frame:number;x:number;y:number}[]=[];
  const {descriptor,textures}=this.assets,duration=clipDuration(descriptor.clip);
  for(const event of snapshot.events){
   const point=inkRelease(event.tactical),elapsed=simTimeMs-event.tick*(snapshot.tickDurationMs??500);
   if(!point||elapsed<0||elapsed>=duration)continue;
   visible.add(event.id);
   let view=this.nodes.get(event.id);
   if(!view){const node=new Container(),ray=new Graphics(),ink=new Sprite();node.eventMode='none';node.addChild(ray,ink);this.parent.addChild(node);view={node,ray,ink};this.nodes.set(event.id,view);}
   const frame=frameAt(descriptor.clip,elapsed),target=project(point.x,point.y),texture=textures[`inkFx/ink/ground/${String(frame).padStart(2,'0')}`];
   view.ink.texture=texture;
   view.ink.anchor.set(descriptor.groundPivot[0]/texture.orig.width,descriptor.groundPivot[1]/texture.orig.height);
   view.ink.scale.set(descriptor.renderScale);view.ink.position.copyFrom(target);
   view.ray.clear();
   const tip=poses.find(pose=>pose.id===event.tactical!.actorId)?.castReleaseTip;
   if(tip&&elapsed<125){const u=elapsed/125;view.ray.moveTo(tip.x,tip.y).lineTo(tip.x+(target.x-tip.x)*u,tip.y+(target.y-tip.y)*u).stroke({color:0x5d7775,width:2,alpha:1-u});}
   report.push({eventId:event.id,frame,...point});
  }
  for(const [id,view]of this.nodes)if(!visible.has(id)){view.node.destroy({children:true});this.nodes.delete(id);}
  return report;
 }
 private updateShader(snapshot:Snapshot,simTimeMs:number,poses:readonly ReleasePose[]){
  const visible=new Set<string>(),report:{eventId:number;frame:number;x:number;y:number}[]=[];
  const tickMs=snapshot.tickDurationMs??500,duration=clipDuration(this.assets.descriptor.clip);
  const draw=(key:string,x:number,y:number,progress:number,seed:number,mode:number,width:number,height:number,depth?:number)=>{
   visible.add(key);let view=this.shaderNodes.get(key);
   if(!view){view=new InkShaderMesh(width,height);this.shaderNodes.set(key,view);(depth===undefined?this.parent:this.entityLayer).addChild(view.mesh);}
   view.update(x,y,progress,seed,mode);if(depth!==undefined)view.mesh.zIndex=depth+.01;
  };
  for(const actor of snapshot.tactics?.actorStates??[]){
   const cast=actor.cast,pose=poses.find(p=>p.id===actor.actorId),tip=pose?.staffTip;
   if(actor.weapon!=='staff'||cast?.skillId!=='ink-strike'||!tip)continue;
   const progress=(simTimeMs/tickMs-cast.startedTick)/(cast.releaseTick-cast.startedTick);
   if(progress>=0&&progress<1)draw('cast:'+actor.actorId,tip.x,tip.y,progress,0,1,100,100,pose?.y??tip.y);
  }
  for(const event of snapshot.events){
   const tactical=event.tactical,point=inkRelease(tactical),elapsed=simTimeMs-event.tick*tickMs;
   if(point&&elapsed>=0&&elapsed<duration){const target=project(point.x,point.y);draw('release:'+event.id,target.x,target.y,elapsed/duration,event.id%997/997,0,150,75);report.push({eventId:event.id,frame:frameAt(this.assets.descriptor.clip,elapsed),...point});
    const pose=snapshot.tick===event.tick?poses.find(p=>p.id===tactical?.actorId):undefined,tip=pose?.castReleaseTip;
    if(tip&&elapsed<125){const dx=target.x-tip.x,dy=target.y-tip.y;draw('ray:'+event.id,(tip.x+target.x)/2,(tip.y+target.y)/2,elapsed/125,event.id%997/997,3,Math.hypot(dx,dy),12,pose?.y??tip.y);this.shaderNodes.get('ray:'+event.id)!.mesh.rotation=Math.atan2(dy,dx);}
   }
   if(tactical?.action==='cast'&&tactical.phase==='interrupted'&&snapshot.tick===event.tick&&elapsed>=0&&elapsed<250){const pose=poses.find(p=>p.id===tactical.actorId),tip=pose?.staffTip??(pose?.worldPosition?project(pose.worldPosition.x,pose.worldPosition.y):undefined);if(tip)draw('interrupt:'+event.id,tip.x,tip.y,elapsed/250,event.id%997/997,2,80,80,pose?.y??tip.y);}
  }
  for(const [key,view] of this.shaderNodes)if(!visible.has(key)){view.destroy();this.shaderNodes.delete(key);}
  return report;
 }

}
