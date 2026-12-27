import { project } from '../../isoGeometry';
import { inkCue, type Cue } from '../events';
import { inkPoses, tipAt } from './cels';

export function foot(x:number,y:number) {
  const p=project(x,y);
  return {x:560+2*p.x,y:340+2*p.y};
}
const start=foot(-1.65,1.65), near=foot(-.65,.65);
export const enemy=foot(1,-1);
export type Mode='combo'|'ink'|'blink';
export const nextCast=8;

/** Illustrative sim8-shaped ink receipt and proposed blink, NOT a network trace. */
export function frame(mode:Mode, interrupt:boolean, tick:number, reduced=false) {
  const second=mode==='combo' && tick>=nextCast;
  const waiting=mode==='combo' && tick>=4 && !second;
  const ink=mode==='ink'||second;
  const time=tick-(second?nextCast:0);
  const fail=interrupt && (ink||mode==='blink');
  const released=time>=2;
  const {cast,hit,age}=ink ? inkPoses(time,fail,reduced) : {cast:0,hit:0,age:(time%2)/2};
  const actor=ink||(!fail&&released)?near:start;
  let cue:Cue|undefined;
  if(ink) {
    cue=inkCue({
      action:'cast', actorId:'scribe',targetId:'guard',
      phase:!released?'started':fail?'interrupted':'released',
      targetPosition:released&&!fail?{x:1,y:-1}:undefined,
      values:released&&!fail?{hpBefore:80,hpAfter:64}:{},
    },foot,tipAt(actor,cast));
  } else if(!waiting) {
    cue=!released?{kind:'fold',origin:start}:fail?{kind:'recoil',origin:start}
      :{kind:'blink',origin:start,landing:near};
  }
  const phase=waiting?`开咏冷却 · 余 ${Math.ceil(nextCast-tick)} 拍`:!released?'起手':fail?'中断':time>=3?'收势':ink?'释放 · 命中':'释放 · 落脚';
  return { actor, cast, hit, cue, age, phase, ink, damage:cue?.kind==='strike'?cue.damage:undefined };
}
