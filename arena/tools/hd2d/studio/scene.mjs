import * as T from "three";
import {cels} from "./ruler.mjs";
import {furnish} from "./room.mjs";
import {doll} from "./doll.mjs";

const renderer=new T.WebGLRenderer({antialias:true});
renderer.setPixelRatio(Math.min(2,devicePixelRatio));
document.body.prepend(renderer.domElement);
const scene=new T.Scene();
scene.background=new T.Color(0x192437);
const camera=new T.OrthographicCamera(-1,1,1,-1,.01,60);
const yaw=Math.PI/4,pitch=Math.PI/6;
const stage=new T.Group();
stage.rotation.y=yaw;
scene.add(stage);
const [actors]=await Promise.all([Promise.all(cels.map(spec=>doll(spec,pitch))),furnish(scene)]);
const offsets=[-1.65,-.56,.56,1.7];
for(const [i,actor] of actors.entries()){
  actor.root.position.set(offsets[i],.01,0);
  stage.add(actor.root);
}
const $=id=>document.getElementById(id);
const state={near:false,cape:true,walk:false,ruler:true,clean:false};
function layout(){
  const aspect=innerWidth/innerHeight;
  const height=state.near?Math.max(2.6,1.52/aspect):Math.max(4.5,5.0/aspect);
  Object.assign(camera,{left:-height*aspect/2,right:height*aspect/2,top:height/2,bottom:-height/2});
  camera.updateProjectionMatrix();
  renderer.setSize(innerWidth,innerHeight);
  for(const key of Object.keys(state))$(key).setAttribute("aria-pressed",String(state[key]));
  $("marks").hidden=!state.ruler||state.clean;
  $("caption").hidden=state.clean;
  document.querySelector("nav").hidden=state.clean;
  $("caption").textContent=state.walk?"书廊  /  步幅与接地":state.near?"书廊  /  衣装近察":"书廊  /  四头身尺度";
}
function toggle(key){
  state[key]=!state[key];
  if(key==="walk"&&state.walk)state.ruler=false;
  if(key==="ruler"&&state.ruler){state.walk=false;state.near=false}
  layout();
}
for(const key of Object.keys(state))$(key).onclick=()=>toggle(key);
renderer.domElement.onclick=()=>{if(state.clean)toggle("clean")};
addEventListener("resize",layout);
addEventListener("keydown",e=>{
  if(e.repeat)return;
  const key={c:"cape",w:"walk",z:"near",h:"clean",r:"ruler",Escape:"clean"}[e.key];
  if(key)toggle(key);
});
layout();
let previous=0, distance=0;
renderer.setAnimationLoop(ms=>{
  const dt=Math.min(.08,(ms-previous)/1000);previous=ms;
  distance=state.walk?distance+dt*1.05:0;
  const turn=(distance+1.04)%6.4;
  const x=state.walk?1.6-Math.abs(turn-3.2):offsets[1];
  const hero=actors[1].root;
  hero.position.set(x,.01,state.walk?1.18:0);
  const focus=state.near?hero.position.clone().applyQuaternion(stage.quaternion):new T.Vector3();
  focus.y=.84;
  camera.position.copy(focus).add(new T.Vector3(10,8.164966,10));
  camera.lookAt(focus);
  for(const [i,a] of actors.entries()){
    a.pose(ms/1000,i===1?distance:0,i===1?(turn>3.2?-1:1):i===2?-1:1,state.cape);
  }
  renderer.render(scene,camera);
  for(const a of actors)a.project(camera);
  document.body.dataset.ready="true";
  document.body.dataset.walkX=x.toFixed(3);
});
