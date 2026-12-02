import {chromium} from '@playwright/test';
import {mkdir,writeFile} from 'node:fs/promises';
import {join} from 'node:path';

// Usage: node wardrobe-evidence.mjs output-directory [SW|SE|...]
const [out,direction='SW']=process.argv.slice(2),ui=process.env.ARENA_UI_URL??'http://127.0.0.1:5216';
await mkdir(out,{recursive:true});
const browser=await chromium.launch({args:['--enable-unsafe-swiftshader']});
try{
 const page=await browser.newPage({viewport:{width:1180,height:850}});
 await page.goto(`${ui}/animation-lab?doll=r2&facing=${direction}`);
 const canvas=page.getByTestId('sw-doll-canvas');
 await page.getByLabel('SW披肩').setChecked(false);
 await page.getByLabel('SW发型').selectOption('bob');
 const frames=[];
 for(const coat of ['ink','field']){
  await page.getByLabel('R2试装上衣').selectOption(coat);
  await page.locator(`[data-ready=true][data-rendered-coat="${coat}"][data-rendered-mantle=false] canvas`).waitFor();
  frames.push((await canvas.locator('canvas').screenshot()).toString('base64'));
 }
 const board=await browser.newPage({viewport:{width:600,height:580}});
 await board.setContent(`<style>*{box-sizing:border-box}body{margin:0;background:#eee9dc;color:#413729;display:flex;font:17px serif}.frame{position:relative;width:300px;height:580px;overflow:hidden;text-align:center}.frame img{position:absolute;left:-103px;top:-21px}.frame span{position:relative;top:548px}</style>`+
  frames.map((f,i)=>`<div class="frame"><img src="data:image/png;base64,${f}"><span>${direction}　${i?'行装':'墨衣'}</span></div>`).join(''));
 await board.locator('img').evaluateAll(imgs=>Promise.all(imgs.map(i=>i.decode())));
 await board.screenshot({path:join(out,'coats-atelier.jpg'),quality:92});
 await page.goto(`${ui}/camera-sample?dollRevision=r2&facing=${direction}&coat=field`);
 await page.getByLabel('样板衣装').selectOption('none');
 await page.waitForFunction(d=>JSON.parse(document.querySelector('[data-actors]')?.dataset.actors||'[]')
  .some(a=>a.renderedFacing===d&&a.textures.includes(`r2-atlas:${d}/coat-field`)&&!a.textures.includes(`r2-atlas:${d}/mantle`)),direction);
 const actors=JSON.parse(await page.locator('[data-actors]').getAttribute('data-actors'));
 await page.screenshot({path:join(out,'coat-map.jpg'),quality:90});
 await writeFile(join(out,'coat-draw.json'),JSON.stringify(actors,null,2));
 console.log(direction,actors.map(a=>a.textures));
}finally{await browser.close();}
