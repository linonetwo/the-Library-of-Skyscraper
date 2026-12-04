import {Container,GlProgram,Graphics,Mesh,MeshGeometry,Shader,Sprite,UniformGroup,type Texture} from 'pixi.js';
import {project,diamond} from './isoGeometry';
import type {FloorTile} from './mapLayout';

// Development fixtures use the same replaceable atlas registration.
export const roomLamps=[
 {id:'fixture-lantern-3',asset:'library-lantern',surfaceId:'room-3',x:-5,y:7,z:0,emitterHeight:.676},
] as const;
export type RoomLamp=(typeof roomLamps)[number];
export function activeRoomLamps(tiles:FloorTile[]){return lightingEnabled()&&lampEnabled()?roomLamps.filter(l=>tiles.some(t=>t.roomId===l.surfaceId&&t.x===l.x&&t.y===l.y)):[];}
export const lightingEnabled=()=>new URLSearchParams(window.location.search).get('lighting')==='fixture';
export const lampEnabled=()=>new URLSearchParams(window.location.search).get('lamp')!=='off';
const vertex=`in vec2 aPosition; in vec2 aUV; uniform mat3 uProjectionMatrix; uniform mat3 uWorldTransformMatrix; uniform mat3 uTransformMatrix; out vec2 vUV; void main(){vUV=aUV;vec3 p=uProjectionMatrix*uWorldTransformMatrix*uTransformMatrix*vec3(aPosition,1.);gl_Position=vec4(p.xy,0.,1.);}`;
const fragment=`precision highp float; in vec2 vUV; uniform float uMode; uniform float uIntensity; out vec4 finalColor; void main(){vec2 p=vUV*2.-1.; float a;if(uMode<.5){a=pow(max(0.,1.-length(p)),1.7)*uIntensity;finalColor=vec4(.42*a,.25*a,.09*a,a);}else if(uMode<1.5){float r=length(p);a=(1.-smoothstep(.3,1.,r))*uIntensity;finalColor=vec4(.025*a,.035*a,.04*a,a);}else{a=(1.-smoothstep(.12,1.,length(p)))*uIntensity;finalColor=vec4(.95*a,.46*a,.12*a,a);}}`;
function mesh(width:number,height:number,mode:number,intensity:number){
 const geometry=new MeshGeometry({positions:new Float32Array([-width/2,-height/2,width/2,-height/2,width/2,height/2,-width/2,height/2]),uvs:new Float32Array([0,0,1,0,1,1,0,1]),indices:new Uint32Array([0,1,2,0,2,3])});
 const uniforms=new UniformGroup({uMode:{value:mode,type:'f32'},uIntensity:{value:intensity,type:'f32'}});
 const shader=new Shader({glProgram:GlProgram.from({vertex,fragment}),resources:{lightUniforms:uniforms}});
 const node=new Mesh({geometry,shader});node.eventMode='none';return {node,uniforms,dispose(){node.destroy();geometry.destroy(true);shader.destroy(false);}};
}
/** Each receiver is clipped to a real floor tile; UV is world XY relative to the lamp. */
export function paintRoomLight(ground:Container,entities:Container,tiles:FloorTile[],textures:Record<string,Texture>){
 if(!lightingEnabled())return;
 for(const roomLamp of roomLamps){
 if(!tiles.some(t=>t.roomId===roomLamp.surfaceId&&t.x===roomLamp.x&&t.y===roomLamp.y))continue;
 const lamp=project(roomLamp.x,roomLamp.y);
 const prototype=new Graphics().ellipse(0,2,20,10).fill(0x3a2c1c).roundRect(-12,-15,24,15,3).fill(0x5c4026).rect(-3,-31,6,16).fill(0x553921).circle(0,-34,8).fill(lampEnabled()?0xf4c476:0x695c48);
 const texture=textures[roomLamp.asset];const sprite=texture?new Sprite(texture):undefined;if(sprite){if(texture?.defaultAnchor)sprite.anchor.copyFrom(texture.defaultAnchor);else sprite.anchor.set(64/128,172/200);prototype.destroy();}const fixture=sprite??prototype;
 fixture.position.copyFrom(lamp);fixture.zIndex=lamp.y;fixture.eventMode='none';fixture.label='lighting:'+roomLamp.id;entities.addChild(fixture);
 if(lampEnabled()){const core=mesh(14,18,2,.24);core.node.blendMode='add';core.node.position.set(sprite?-1:0,sprite?-53:-34);fixture.addChild(core.node);fixture.on('destroyed',()=>core.dispose());}
 if(!lampEnabled())continue;
 const geometryPositions:number[]=[],uvs:number[]=[],indices:number[]=[];const radius=3;
 for(const t of tiles){if(t.roomId!==roomLamp.surfaceId||Math.hypot(t.x-roomLamp.x,t.y-roomLamp.y)>radius+1)continue;
  const i=geometryPositions.length/2;
  for(const [dx,dy] of [[-.5,-.5],[.5,-.5],[.5,.5],[-.5,.5]]){const v=project(t.x+dx,t.y+dy);geometryPositions.push(v.x,v.y);uvs.push(.5+(t.x+dx-roomLamp.x)/(radius*2),.5+(t.y+dy-roomLamp.y)/(radius*2));}
  indices.push(i,i+1,i+2,i,i+2,i+3);
 }
 const geometry=new MeshGeometry({positions:new Float32Array(geometryPositions),uvs:new Float32Array(uvs),indices:new Uint32Array(indices)});
 const shader=new Shader({glProgram:GlProgram.from({vertex,fragment}),resources:{lightUniforms:new UniformGroup({uMode:{value:0,type:'f32'},uIntensity:{value:.46,type:'f32'}})}});
 const node=new Mesh({geometry,shader});node.blendMode='add';node.eventMode='none';ground.addChild(node);
 node.on('destroyed',()=>{geometry.destroy(true);shader.destroy(false);});
 }
}
export function createActorLightShadow(parent:Container){
 const contact=mesh(40,20,1,.18),cast=mesh(66,23,1,.24),mask=new Graphics();parent.addChildAt(cast.node,0);parent.addChildAt(contact.node,1);parent.addChild(mask);cast.node.mask=mask;contact.node.mask=mask;
 return {update(x:number,y:number,height:number,lamp:RoomLamp|undefined,tiles:readonly FloorTile[],screenX:number,screenY:number){
  const dx=x-(lamp?.x??x),dy=y-(lamp?.y??y),d=Math.hypot(dx,dy),screen=project(dx,dy),n=Math.hypot(screen.x,screen.y)||1;
  cast.uniforms.uniforms.uIntensity=lamp?.surfaceId? .3*Math.max(0,1-d/3):0;
  const groundHeight=height*78.384;cast.node.position.set(screen.x/n*(15+height*5),screen.y/n*(15+height*5)+groundHeight);cast.node.rotation=Math.atan2(screen.y,screen.x);
  contact.node.y=groundHeight;contact.uniforms.uniforms.uIntensity=.18*Math.max(0,1-height/2);
  mask.clear();for(const tile of tiles){if(Math.abs(tile.x-x)>2||Math.abs(tile.y-y)>2)continue;const p=project(tile.x,tile.y);mask.poly(diamond(p.x-screenX,p.y-screenY)).fill(0xffffff);}
 },destroy(){cast.dispose();contact.dispose();mask.destroy();}};
}
