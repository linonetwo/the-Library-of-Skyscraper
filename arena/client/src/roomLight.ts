import {Container,GlProgram,Graphics,Mesh,MeshGeometry,Shader,UniformGroup} from 'pixi.js';
import {project} from './isoGeometry';
import type {FloorTile} from './mapLayout';

// Development fixture; replace with the registered lantern asset when available.
export const roomLamp={id:'fixture-lantern-0',asset:'lantern',surfaceId:'room-0',x:-1,y:-1,z:0,emitterHeight:34/78.384} as const;
export const lightingEnabled=()=>new URLSearchParams(window.location.search).get('lighting')==='fixture';
export const lampEnabled=()=>new URLSearchParams(window.location.search).get('lamp')!=='off';
const vertex=`in vec2 aPosition; in vec2 aUV; uniform mat3 uProjectionMatrix; uniform mat3 uWorldTransformMatrix; uniform mat3 uTransformMatrix; out vec2 vUV; void main(){vUV=aUV;vec3 p=uProjectionMatrix*uWorldTransformMatrix*uTransformMatrix*vec3(aPosition,1.);gl_Position=vec4(p.xy,0.,1.);}`;
const fragment=`precision highp float; in vec2 vUV; uniform float uMode; uniform float uIntensity; out vec4 finalColor; void main(){vec2 p=vUV*2.-1.; float a;if(uMode<.5){a=pow(max(0.,1.-length(p)),1.7)*uIntensity;finalColor=vec4(.42*a,.25*a,.09*a,a);}else{float r=length(p);a=(1.-smoothstep(.3,1.,r))*uIntensity;finalColor=vec4(.025*a,.035*a,.04*a,a);}}`;
function mesh(width:number,height:number,mode:number,intensity:number){
 const geometry=new MeshGeometry({positions:new Float32Array([-width/2,-height/2,width/2,-height/2,width/2,height/2,-width/2,height/2]),uvs:new Float32Array([0,0,1,0,1,1,0,1]),indices:new Uint32Array([0,1,2,0,2,3])});
 const uniforms=new UniformGroup({uMode:{value:mode,type:'f32'},uIntensity:{value:intensity,type:'f32'}});
 const shader=new Shader({glProgram:GlProgram.from({vertex,fragment}),resources:{lightUniforms:uniforms}});
 const node=new Mesh({geometry,shader});node.eventMode='none';return {node,uniforms,dispose(){node.destroy();geometry.destroy(true);shader.destroy(false);}};
}
/** Each receiver is clipped to a real floor tile; UV is world XY relative to the lamp. */
export function paintRoomLight(ground:Container,entities:Container,tiles:FloorTile[]){
 if(!lightingEnabled()||!tiles.some(t=>t.roomId===roomLamp.surfaceId&&t.x===roomLamp.x&&t.y===roomLamp.y))return;
 const lamp=project(roomLamp.x,roomLamp.y);
 const fixture=new Graphics().ellipse(0,2,20,10).fill(0x3a2c1c).roundRect(-12,-15,24,15,3).fill(0x5c4026).rect(-3,-31,6,16).fill(0x553921).circle(0,-34,8).fill(lampEnabled()?0xf4c476:0x695c48);
 fixture.position.copyFrom(lamp);fixture.zIndex=lamp.y;fixture.eventMode='none';fixture.label='lighting:fixture-lantern-0';entities.addChild(fixture);
 if(!lampEnabled())return;
 const geometryPositions:number[]=[],uvs:number[]=[],indices:number[]=[];const radius=3;
 for(const t of tiles){if(t.roomId!==roomLamp.surfaceId||Math.hypot(t.x-roomLamp.x,t.y-roomLamp.y)>radius+1)continue;
  const i=geometryPositions.length/2;
  for(const [dx,dy] of [[-.5,-.5],[.5,-.5],[.5,.5],[-.5,.5]]){const v=project(t.x+dx,t.y+dy);geometryPositions.push(v.x,v.y);uvs.push(.5+(t.x+dx-roomLamp.x)/(radius*2),.5+(t.y+dy-roomLamp.y)/(radius*2));}
  indices.push(i,i+1,i+2,i,i+2,i+3);
 }
 const geometry=new MeshGeometry({positions:new Float32Array(geometryPositions),uvs:new Float32Array(uvs),indices:new Uint32Array(indices)});
 const shader=new Shader({glProgram:GlProgram.from({vertex,fragment}),resources:{lightUniforms:new UniformGroup({uMode:{value:0,type:'f32'},uIntensity:{value:.28,type:'f32'}})}});
 const node=new Mesh({geometry,shader});node.blendMode='add';node.eventMode='none';ground.addChild(node);
 node.on('destroyed',()=>{geometry.destroy(true);shader.destroy(false);});
}
export function createActorLightShadow(parent:Container){
 const contact=mesh(40,20,1,.18),cast=mesh(66,23,1,.24);parent.addChildAt(cast.node,0);parent.addChildAt(contact.node,1);
 return {update(x:number,y:number,height:number,active:boolean){const dx=x-roomLamp.x,dy=y-roomLamp.y,d=Math.hypot(dx,dy);const screen=project(dx,dy);const n=Math.hypot(screen.x,screen.y)||1;const strength=active?Math.max(0,1-d/3):0;cast.uniforms.uniforms.uIntensity=.3*strength;cast.node.position.set(screen.x/n*(15+height*5),screen.y/n*(15+height*5));cast.node.rotation=Math.atan2(screen.y,screen.x);contact.uniforms.uniforms.uIntensity=.18;},setHeight(y:number){contact.node.y=y;cast.node.y+=y;},destroy(){cast.dispose();contact.dispose();}};
}
