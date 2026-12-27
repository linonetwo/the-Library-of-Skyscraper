import { Application, Assets, Container, Graphics, Rectangle, Sprite, Texture } from 'pixi.js';
import { spellView } from '../SpellView';
import { enemy, frame, nextCast, type Mode } from './score';
import { cell } from './cels';
import { hall } from './hall';
import './stage.css';

const el=(id:string)=>document.getElementById(id)!;
const range=el('time') as HTMLInputElement;
const reduced=matchMedia('(prefers-reduced-motion: reduce)').matches;
const app=new Application();

async function character(url:string) {
  const {source}=await Assets.load<Texture>(url);
  const {width,height,x,y,scale}=cell;
  const frames=Array.from({length:6},(_,i)=>new Texture({
    source,frame:new Rectangle(i%3*width,Math.floor(i/3)*height,width,height),
  }));
  const sprite=new Sprite(frames[0]);
  sprite.anchor.set(x/width,y/height);
  sprite.scale.set(scale);
  return {sprite,frames};
}

async function setup(){
  await app.init({width:1120,height:500,preference:'webgl',autoStart:false,antialias:true});
  el('scene').prepend(app.canvas);
  const [hero,guard]=await Promise.all([
    character(new URL('./cast-cels.webp',import.meta.url).href),
    character(new URL('./hit-cels.webp',import.meta.url).href),
  ]);
  app.stage.addChild(hall());
  const ground=app.stage.addChild(new Container()), actors=app.stage.addChild(new Container());
  const front=app.stage.addChild(new Container()), fx=spellView(ground,front);
  const shadows=new Graphics();
  ground.addChildAt(shadows,0);
  actors.addChild(hero.sprite,guard.sprite);
  guard.sprite.position.copyFrom(enemy);

  let mode:Mode='combo', interrupt=false, playing=!reduced, tick=0, anchor=performance.now();
  function draw(){
    const {actor, cast, hit, cue, age, phase, ink, damage}=frame(mode,interrupt,tick,reduced);
    fx.sample(cue,age,reduced);
    hero.sprite.texture=hero.frames[cast];
    guard.sprite.texture=guard.frames[hit];
    hero.sprite.position.copyFrom(actor);
    hero.sprite.alpha=reduced ? 1 : cue?.kind==='fold' ? 1-age**4
      : cue?.kind==='blink' ? Math.min(1,age*5) : 1;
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
