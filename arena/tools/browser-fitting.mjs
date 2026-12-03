import {z} from 'zod';

const direction=z.enum(['N','NE','E','SE','S','SW','W','NW']);
export const fittingSchemas=[
 ...['openCharacterFitting','closeCharacterFitting','equipCharacterFitting'].map(type=>z.object({type:z.literal(type)}).strict()),
 z.object({type:z.literal('openFitting'),direction:direction.optional()}).strict(),
 z.object({type:z.literal('dressFitting'),direction:direction.optional(),coat:z.enum(['ink','field']).optional(),
  hair:z.enum(['bob','bun','none']).optional(),mantle:z.boolean().optional()}).strict(),
];
const host=page=>page.getByTestId('sw-doll-canvas');
const ready=page=>page.locator('[data-testid="sw-doll-canvas"][data-ready=true] canvas').waitFor();
const labels={direction:'R2试装方向',coat:'R2试装上衣',hair:'SW发型',mantle:'SW披肩'};

export async function performFittingAction(page,action){
 if(action.type==='openCharacterFitting'){
  const enter=page.getByRole('button',{name:'试穿衣装',exact:true});
  if(!await enter.isVisible())await page.getByRole('button',{name:'角色详情',exact:true}).click();
  await enter.click();await ready(page);return true;
 }
 if(action.type==='closeCharacterFitting'){
  await page.getByRole('button',{name:'关闭试穿衣装',exact:true}).click();return true;
 }
 if(action.type==='equipCharacterFitting'){
  const dialog=page.getByRole('dialog',{name:'试穿衣装',exact:true});
  await dialog.getByRole('button',{name:'装备到角色',exact:true}).click();
  await dialog.waitFor({state:'hidden'});return true;
 }
 if(action.type==='returnToArena'&&isFittingPage(new URL(page.url()))){
  await page.goto(new URL('/',page.url()).href);return true;
 }
 if(action.type==='openFitting'){
  const url=new URL('/animation-lab?doll=r2',page.url());
  if(action.direction)url.searchParams.set('facing',action.direction);
  await page.goto(url.href);await ready(page);return true;
 }
 if(action.type!=='dressFitting')return false;
 for(const slot of ['direction','coat','hair','mantle']){
  if(action[slot]===undefined)continue;
  const control=page.getByLabel(labels[slot],{exact:true});
  if(slot==='mantle')await control.setChecked(action.mantle);
  else await control.selectOption(action[slot]);
 }
 await ready(page);return true;
}

export const isFittingPage=url=>url.pathname==='/animation-lab'&&['r2','sw-r2'].includes(url.searchParams.get('doll'));
export async function readFittingState(page){
 const control=page.getByLabel(labels.direction,{exact:true});
 const directions=await control.locator('option').evaluateAll(list=>list.map(option=>option.value));
 const state=await host(page).evaluate(el=>({...el.dataset}));
 return {study:'fitting',directions,ready:state.ready==='true',direction:state.renderedDirection,
  hair:state.renderedHair,coat:state.renderedCoat,mantle:state.renderedMantle==='true',
  coatAvailable:await page.getByLabel(labels.coat,{exact:true}).isEnabled()};
}
