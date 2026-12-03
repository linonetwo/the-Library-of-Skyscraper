import type {Locator,Page} from '@playwright/test';
import {mkdir} from 'node:fs/promises';
import {join} from 'node:path';
import {test,expect} from '../twoClientFixture';
import {openMenu} from './hud-helpers';
import {state,until,move} from './tactical-helpers';
import {performFittingAction} from '../../tools/browser-fitting.mjs';
import {performMapAction} from '../../tools/browser-map.mjs';

const withoutTravel=(id:string,room:string)=>(s:any)=>s.actors.some((a:any)=>a.id===id&&a.roomId===room&&!a.travel);
const drawn=(map:Locator,id:string)=>map.evaluate((el,id)=>JSON.parse((el as HTMLElement).dataset.actors??'[]').find((a:any)=>a.id===id)?.textures??[],id);
async function enter(page:Page){
 await page.goto('/');await openMenu(page,'联机大厅');
}
async function shot(page:Page,name:string){
 if(!process.env.FITTING_CAPTURE_DIR)return;
 await mkdir(process.env.FITTING_CAPTURE_DIR,{recursive:true});
 await page.screenshot({path:join(process.env.FITTING_CAPTURE_DIR,name+'.jpg'),quality:91});
}
test('guest sees the host field coat on the battlefield, after reconnect, and in replay',async({pairedContexts:[one,two]})=>{
 // Two live Pixi maps plus reconnect and replay also run on software-rendered CI.
 test.setTimeout(240000);
 const host=await one.newPage(),guest=await two.newPage();
 const errors:string[]=[];for(const page of [host,guest])page.on('pageerror',error=>errors.push(error.message));
 await enter(host);await host.getByRole('button',{name:/创建联机/}).click();
 await host.getByRole('button',{name:'角色详情',exact:true}).waitFor();
 const session=await state(host);
 await enter(guest);await guest.getByLabel('使用赛局编号加入').fill(session.sessionId);
 await guest.getByRole('button',{name:'加入赛局',exact:true}).click();
 await until(host,s=>s.players.length===2);
 // The gatherer's zero slot offset preserves the final corridor bearing.
 // The scout takes one further step west to its formation slot, ending NW on screen.
 await host.getByRole('button',{name:'选择采撷师',exact:true}).click();
 const id='p1-gatherer';
 await host.getByRole('button',{name:'角色详情',exact:true}).click();
 const staff=host.getByLabel('携带法杖');if(await staff.isChecked())await staff.click();
 await expect(staff).not.toBeChecked();
 const tryOn=host.getByRole('button',{name:'试穿衣装',exact:true});
 await tryOn.click();
 const fitting=host.getByRole('dialog',{name:'试穿衣装'});
 await fitting.getByLabel('R2试装上衣').selectOption('field');
 await fitting.getByLabel('SW披肩').setChecked(false);
 await performFittingAction(host,{type:'equipCharacterFitting'});
 await expect(fitting).toHaveCount(0);
 await until(guest,s=>s.actors.some((a:any)=>a.id===id&&a.appearance.top==='field'&&a.appearance.mantle===false&&!a.appearance.weapon));
 await tryOn.click();await expect(fitting.getByLabel('R2试装上衣')).toHaveValue('field');
 await fitting.getByLabel('R2试装上衣').selectOption('ink');await host.keyboard.press('Escape');
 await move(host,'room-2');await until(host,withoutTravel(id,'room-2'));
 const layer='r2-atlas:SW/coat-field';
 for(const page of [host,guest]){
  await expect.poll(()=>drawn(page.locator('.pixi-map').first(),id),{timeout:12000}).toContain(layer);
 }
 await guest.reload();await expect.poll(()=>drawn(guest.locator('.pixi-map').first(),id),{timeout:15000}).toContain(layer);
 await performMapAction(guest,{type:'selectRoom',room:'room-2'});
 await guest.getByRole('button',{name:'关闭房间详情',exact:true}).click();
 // Zoom is screenshot preparation, not part of the wardrobe/reconnect contract.
 if(process.env.FITTING_CAPTURE_DIR)for(let i=0;i<8;i++)await guest.getByLabel('放大地图').click();
 await shot(guest,'guest-field-coat');
 await host.getByRole('button',{name:'角色详情',exact:true}).click();
 for(const coat of ['ink','field']){
  await tryOn.click();
  await fitting.getByLabel('R2试装上衣').selectOption(coat);
  const acknowledgement=host.waitForResponse(response=>response.url().endsWith('/commands')&&response.request().postDataJSON()?.type==='equip');
  await fitting.getByRole('button',{name:'装备到角色'}).click();
  const response=await acknowledgement;
  expect(response.status()).toBe(200);
  const equipped=await response.json();
  expect(equipped.actors.find((actor:any)=>actor.id===id).appearance).toMatchObject({top:coat,mantle:false,weapon:false});
  await expect(fitting).toHaveCount(0);
  await expect.poll(()=>drawn(guest.locator('.pixi-map').first(),id)).toContain(`r2-atlas:SW/coat-${coat}`);
  await shot(guest,`guest-${coat}-still`);
 }
 await openMenu(host,'赛局日志');await host.getByRole('button',{name:'播放赛局回放'}).click();
 const replay=host.getByRole('dialog',{name:'书苑行迹 · 赛局回放'});
 const progress=replay.getByLabel('回放进度');await progress.fill((await progress.getAttribute('max'))!);
 await expect.poll(()=>drawn(replay.locator('.pixi-map'),id),{timeout:15000}).toContain(layer);
 await shot(host,'replay-field-coat');
 expect(errors).toEqual([]);
});
