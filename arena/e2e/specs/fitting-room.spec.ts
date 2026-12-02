import {test,expect} from '@playwright/test';
import {mkdir} from 'node:fs/promises';
import {join} from 'node:path';

test('try on a field coat in a live training room, then return to the same actor',async({page})=>{
 const pageErrors:string[]=[];page.on('pageerror',error=>pageErrors.push(error.message));
 await page.setViewportSize({width:1180,height:850});
 await page.goto('/');
 await page.getByRole('button',{name:'开启训练远征',exact:true}).click();
 await page.getByRole('button',{name:'角色详情',exact:true}).click();
 const before=await page.evaluate(()=>sessionStorage.getItem('arena-session'));
 expect(before).toBeTruthy();
 await page.getByRole('button',{name:'试穿衣装',exact:true}).click();
 const room=page.getByRole('dialog',{name:'试穿衣装'});
 await room.getByLabel('R2试装上衣').selectOption('field');
 await room.getByLabel('SW披肩').setChecked(false);
 await expect(room.getByTestId('sw-doll-canvas')).toHaveAttribute('data-rendered-coat','field');
 await expect(room.getByTestId('sw-doll-canvas')).toHaveAttribute('data-rendered-mantle','false');
 if(process.env.FITTING_CAPTURE_DIR){
  await mkdir(process.env.FITTING_CAPTURE_DIR,{recursive:true});
  await page.screenshot({path:join(process.env.FITTING_CAPTURE_DIR,'training-fitting.jpg'),quality:88});
 }
 await page.setViewportSize({width:390,height:844});
 const boxes=await Promise.all([room,room.getByLabel('R2试装上衣'),room.getByRole('button',{name:'关闭试穿衣装'})].map(item=>item.boundingBox()));
 for(const box of boxes){expect(box!.x).toBeGreaterThanOrEqual(0);expect(box!.x+box!.width).toBeLessThanOrEqual(391);}
 await page.keyboard.press('Escape');
 await expect(room).toHaveCount(0);
 expect(await page.evaluate(()=>sessionStorage.getItem('arena-session'))).toEqual(before);
 await expect(page.locator('[data-actors]').first()).toBeVisible();
 await page.getByRole('button',{name:'试穿衣装',exact:true}).click();
 await expect(page.getByRole('dialog',{name:'试穿衣装'}).getByTestId('sw-doll-canvas')).toHaveAttribute('data-ready','true');
 await page.keyboard.press('Escape');
 expect(pageErrors).toEqual([]);
});
