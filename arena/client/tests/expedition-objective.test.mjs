import {test} from 'node:test';
import assert from 'node:assert/strict';
import {expeditionObjective} from '../src/expeditionObjective.ts';
import {reasonName,scenarioText} from '../src/scenarioLabels.ts';
const actor={id:'p1-gatherer',owner:'p1',role:'gatherer',roomId:'resource',hp:100,cargo:24,state:'moving',task:{kind:'gather',target:'resource',stage:'travelling'},travel:{targetRoomId:'base'}};
const base={tick:40,paused:false,phase:'running',rooms:[{id:'base',kind:'base'},{id:'resource',kind:'resource',resources:100},{id:'target',kind:'ruins',name:'书库',enemyHp:0}],actors:[actor],buildings:[],events:[],enemies:[],scenarioConfig:{targetRoomId:'target',catalogGoal:60,buildingCosts:{catalog:25}},scenario:{catalogProgress:0,counterattackSpawned:false,counterattackTick:null}};
const player={id:'p1',materials:10};
test('carried cargo is not deposited construction material; focus actual return destination',()=>{
 const o=expeditionObjective(base,player);assert.match(o.title,/10\/25/);assert.match(o.detail,/携带24返程/);assert.equal(o.roomId,'base');
});
test('enemy materials and catalog do not satisfy own construction goal',()=>{
 const o=expeditionObjective({...base,buildings:[{owner:'p2',kind:'catalog',roomId:'target',hp:100,constructionTicks:16,requiredTicks:16}]},player);assert.match(o.title,/采集并入库/);
});
test('clear guardians before construction; completed own building enables catalog',()=>{
 assert.match(expeditionObjective({...base,enemies:[{id:'guardian-1',roomId:'target',hp:32}]},player).title,/剩余HP 32/);
 const s={...base,buildings:[{owner:'p1',kind:'catalog',roomId:'target',hp:100,constructionTicks:7,requiredTicks:16}]};assert.match(expeditionObjective(s,player).title,/施工43% · 还需5秒/);
 s.buildings[0].constructionTicks=16;assert.match(expeditionObjective(s,player).title,/守住目标建筑 · 0\/60/);
});
test('construction, score and legacy server messages are display-only',()=>{
 assert.match(expeditionObjective(base,{...player,materials:25}).title,/在书库施工/);
 assert.equal(reasonName('守卫存活，编目暂停'),'守卫存活，暂停得分');
 assert.equal(reasonName('需有存活队员驻守编目台'),'需有存活队员驻守目标建筑');
 assert.equal(scenarioText('星砂编目台 已编目'),'星砂书库 已占领');
 const s={...base,result:{winner:'p1',reason:'编目60完成且小队存活，远征胜利'},events:[{playerId:'p1',message:'赛局结算：编目分已锁定'}]};
 const before=structuredClone(s),o=expeditionObjective(s,player);
 assert.match(o.title,/目标得分.*60/);
 assert.match(o.detail,/目标得分已锁定/);
 assert.deepEqual(s,before);
});
test('preparation, counterattack countdown, threat room and settled outcome derive from snapshot',()=>{
 assert.match(expeditionObjective({...base,tick:0,paused:true},player).title,/开始远征/);
 const s={...base,buildings:[{owner:'p1',kind:'catalog',roomId:'target',hp:100}],scenario:{...base.scenario,counterattackTick:50}};assert.match(expeditionObjective(s,player).title,/反扑5秒/);
 s.scenario.counterattackSpawned=true;s.enemies=[{id:'guardian-counterattack',roomId:'resource',hp:20}];assert.equal(expeditionObjective(s,player).roomId,'resource');
 assert.match(expeditionObjective({...base,result:{winner:'p1',reason:'完成编目'}},player).title,/远征胜利/);
});


test('result names rooms and buildings; material balance is inventory rather than cumulative deposits',()=>{
 const o=expeditionObjective({...base,actors:[{...actor,cargo:0}],events:[{playerId:'p1',message:'target catalog 扣除25建材，开始8秒施工'}]}, {...player,materials:9});
 assert.match(o.detail,/库存9材/);assert.match(o.detail,/书库 目标建筑 扣除25建材/);assert.doesNotMatch(o.detail,/catalog|target/);
});


test('published AI owns preparation without inventing unexecuted actor tasks',()=>{
 const s={...base,tick:0,paused:true,actors:[{...actor,task:null,cargo:0,travel:null}]};
 const published={...player,script:{sourceHash:'abcdef0123456789',entry:'main',publishedAtTick:0}};
 const o=expeditionObjective(s,published);
 assert.equal(o.title,'AI规则已接管 → 开始远征');
 assert.match(o.detail,/已发布 abcdef01 · 采集：等待AI首拍/);
 assert.doesNotMatch(o.detail,/待分工|采集运输|推荐分工/);
 const actual=expeditionObjective({...s,actors:[actor]},published);
 assert.match(actual.detail,/采集：采集运输/);
});

test('disabling published AI restores task preparation; preview alone does not publish',()=>{
 const s={...base,tick:0,paused:true,actors:[{...actor,task:null}]};
 assert.match(expeditionObjective(s,{...player,script:null}).title,/推荐分工/);
 assert.match(expeditionObjective(s,player).detail,/待分工/);
 assert.equal(expeditionObjective({...s,actors:[actor]},{...player,script:null}).title,'分工已就绪 → 开始远征');
});

test('taskless AI travelling toward the objective is shown as incoming, never as absent or already working',()=>{
 const travelling={...actor,task:null,cargo:0,roomId:'resource',travel:{targetRoomId:'target'}};
 const o=expeditionObjective({...base,actors:[travelling],enemies:[{id:'guardian',hp:20,roomId:'target'}]},player);
 assert.match(o.detail,/采集：前往目标 · 书库/);
 assert.doesNotMatch(o.detail,/尚无存活执行者|施工中|驻守/);
});
test('leaving the objective does not count as presence even while roomId still names the origin',()=>{
 const leaving={...actor,cargo:0,roomId:'target',task:{kind:'guard',target:'target'},travel:{targetRoomId:'base'}};
 const o=expeditionObjective({...base,actors:[leaving],enemies:[{id:'guardian',hp:20,roomId:'target'}]},player);
 assert.match(o.detail,/目标暂无执行者/);
 assert.match(o.detail,/采集：前往支援/);
 assert.doesNotMatch(o.detail,/尚无存活执行者|施工中|驻守得分/);
});

test('taskless published AI on a different route remains alive and reports its actual destination',()=>{
 const jumping={...actor,id:'p1-guard',role:'guard',task:null,cargo:0,roomId:'resource',
  locomotion:{kind:'jump',phase:'airborne',progress:.298},travel:{targetRoomId:'bridge'}};
 const s={...base,tick:21,paused:true,actors:[jumping],rooms:[...base.rooms,{id:'bridge',name:'星砂编目台'}],
  enemies:[{id:'guardian',hp:80,roomId:'target'}]};
 const o=expeditionObjective(s,{...player,script:{sourceHash:'published'}});
 assert.match(o.title,/剩余HP 80/);
 assert.match(o.detail,/当前目标暂无执行者 · 队友在途：防守：跃桥 · 腾空 · 前往目标 · 星砂书库/);
 assert.doesNotMatch(o.detail,/尚无存活执行者|施工中|驻守得分/);
 assert.equal(o.roomId,'target','the strategic objective still focuses its real room');
});
test('only the absence of living owned actors reports no surviving executor',()=>{
 const s={...base,actors:[{...actor,hp:0,task:null}],enemies:[{id:'guardian',hp:80,roomId:'target'}]};
 assert.match(expeditionObjective(s,player).detail,/尚无存活执行者/);
 const waiting={...actor,task:null,travel:null,cargo:0};
 const o=expeditionObjective({...s,actors:[waiting]},player);
 assert.match(o.detail,/目标暂无执行者/);
 assert.doesNotMatch(o.detail,/尚无存活执行者|前往目标/);
});
