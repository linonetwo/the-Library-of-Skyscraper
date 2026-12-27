import { Application, Assets, Container, Graphics, Sprite } from 'pixi.js';
import { spellView } from '../SpellView';
import { enemy, frame, nextCast, tipAt, type Mode } from './score';
import { hall } from './hall';
import './stage.css';

const el=(id:string)=>document.getElementById(id)!;
const range=el('time') as HTMLInputElement;
const reduced=matchMedia('(prefers-reduced-motion: reduce)').matches;
const app=new Application();
async function setup(){
  await app.init({width:1120,height:500,preference:'webgl',autoStart:false,antialias:true});
  el('scene').prepend(app.canvas);
  const [a,b]=await Promise.all([
    Assets.load(new URL('./hero.webp',import.meta.url).href),
    Assets.load(new URL('./peer.webp',import.meta.url).href),
  ]);
  app.stage.addChild(hall());
  const ground=app.stage.addChild(new Container()), actors=app.stage.addChild(new Container());
  const front=app.stage.addChild(new Container()), fx=spellView(ground,front);
  const hero=new Sprite(a), guard=new Sprite(b);
  const shadows=new Graphics(), staff=new Graphics();
  ground.addChildAt(shadows,0);
  actors.addChild(hero,guard,staff);
  // Match the gallery's ground pivots. Hair above the crown adds no stature.
  hero.anchor.set(214/418,983/984);
  guard.anchor.set(248/471,1002/1003);
  hero.scale.set(189*984/983/a.height);
  guard.scale.set(189*1003/(1002-34)/b.height);
  guard.scale.x*=-1;
  staff.moveTo(-40,130).lineTo(0,0).stroke({width:7,color:0x35192a})
    .moveTo(-40,130).lineTo(0,0).stroke({width:3,color:0xefbd68})
    .poly([0,-17,10,0,0,17,-10,0]).fill(0xbb5125).stroke({width:2,color:0xffdf87})
    .circle(0,0,5).fill(0xfff8bd);

  let mode:Mode='combo', interrupt=false, playing=!reduced, tick=0, anchor=performance.now();
  function draw(){
    const {actor, cue, age, phase, ink, damage}=frame(mode,interrupt,tick);
    fx.sample(cue,age,reduced);
    const kick=reduced?0:Math.sin(Math.min(1,age*4)*Math.PI);
    hero.position.copyFrom(actor);
    hero.scale.x=hero.scale.y*(reduced?1:cue?.kind==='fold'?1-age*.8:cue?.kind==='blink'?Math.min(1,.2+age*4):1);
    hero.rotation=reduced ? 0 : cue?.kind==='charge' ? -.055*age
      : cue?.kind==='break' ? -.12*kick : damage ? .085*kick : 0;
    staff.position.copyFrom(tipAt(actor)); staff.visible=ink;
    guard.position.copyFrom(enemy); guard.rotation=damage ? .14*kick : 0;
    guard.tint=damage&&age<.24?0xff9878:0xffffff;
    shadows.clear();
    for(const p of [actor,enemy]) shadows.ellipse(p.x,p.y,61,14).fill({color:0x010712,alpha:.68});
    el('caster').style.left=`${actor.x/11.2}%`;
    el('hp').textContent=`目标　${80-(damage??0)} / 80`;
    el('hp').style.setProperty('--hp',`${100-(damage??0)*1.25}%`);
    el('delta').textContent=damage&&age<.8?`−${damage}`:'';
    el('delta').style.top=`${34-(reduced?0:age*16)}%`;
    el('phase').textContent=`${ink?'墨印':'折页跃迁'}　/　${phase}`;
    el('tick').textContent=`N + ${tick.toFixed(2)}`;
    range.value=String(tick);
    app.render();
  }
  function seek(t:number,play=false){
    tick=t; playing=play; anchor=performance.now()-tick*800;
    el('play').textContent=playing?'Ⅱ 暂停':'▶ 播放';
    draw();
  }
  function animate(now:number){
    if(playing){
      tick=Math.max(0,now-anchor)/800%Number(range.max);
      draw();
    }
    requestAnimationFrame(animate);
  }
  for(const button of document.querySelectorAll<HTMLButtonElement>('[data-mode]')){
    button.onclick=()=>{
      document.querySelector('[data-mode][aria-pressed=true]')?.setAttribute('aria-pressed','false');
      button.setAttribute('aria-pressed','true');
      mode=button.dataset.mode as Mode;
      range.max=String(mode==='combo'?nextCast+4:4);
      seek(0,!reduced);
    };
  }
  el('interrupt').onclick=()=>{
    interrupt=!interrupt;
    el('interrupt').setAttribute('aria-pressed',String(interrupt));
    seek(mode==='combo'?nextCast+1:1,!reduced);
  };
  el('play').onclick=()=>seek(tick,!playing);
  range.oninput=()=>seek(Math.min(+range.value,+range.max-.001));
  for(const button of document.querySelectorAll<HTMLButtonElement>('[data-at]')){
    button.onclick=()=>seek(+button.dataset.at!+(mode==='combo'?nextCast:0));
  }
  range.max=String(nextCast+4);
  seek(reduced?nextCast+2.2:0,playing);
  requestAnimationFrame(animate);
}
setup().catch(error=>{el('phase').textContent=`WebGL 初始化失败：${error}`;console.error(error);});
