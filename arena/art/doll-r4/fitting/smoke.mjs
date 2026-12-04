import assert from 'node:assert/strict';
import {mkdir} from 'node:fs/promises';
import {pathToFileURL} from 'node:url';
const {chromium}=await import(pathToFileURL(process.env.PLAYWRIGHT_MODULE));
await mkdir(new URL('./evidence/',import.meta.url),{recursive:true});
const browser=await chromium.launch({headless:true});
try{
  const page=await browser.newPage({viewport:{width:1440,height:1120}});
  const errors=[];page.on('pageerror',error=>errors.push(error.message));
  await page.goto(process.env.PREVIEW_URL||'http://127.0.0.1:5220/');
  await page.getByRole('status').filter({hasText:'已载入前发'}).waitFor();
  const pixels=()=>page.locator('#large').evaluate(canvas=>{
    const data=canvas.getContext('2d').getImageData(0,0,canvas.width,canvas.height).data;
    return data.reduce((n,value,index)=>n+(index%4===3&&value>0?1:0),0);
  });
  const combined=await pixels();
  await page.screenshot({path:new URL('./evidence/try-on.png',import.meta.url).pathname,fullPage:true});
  await page.getByLabel('显示前发',{exact:true}).uncheck();
  const face=await pixels();assert.ok(face<combined);
  await page.screenshot({path:new URL('./evidence/face-only.png',import.meta.url).pathname,fullPage:true});
  await page.getByLabel('显示脸部',{exact:true}).uncheck();assert.ok(await pixels()<face);
  await page.getByLabel('显示前发',{exact:true}).check();assert.ok(await pixels()<combined);
  await page.getByLabel('显示脸部',{exact:true}).check();assert.equal(await pixels(),combined);
  for(const [id,width,height] of [['large',540,720],['actual',117,156],['far',72,96]]){
    const box=await page.locator(`#${id}`).boundingBox();assert.equal(box.width,width);assert.equal(box.height,height);
  }
  await page.getByLabel('载入脸部 PNG',{exact:true}).setInputFiles(new URL('./assets/face-c1b.png',import.meta.url).pathname);
  await page.getByRole('status').filter({hasText:'face-c1b.png'}).waitFor();
  await page.getByLabel('配准 x',{exact:true}).fill('74');
  const download=page.waitForEvent('download');await page.getByRole('button',{name:'导出配准 JSON'}).click();
  await page.locator('#import').setInputFiles(await(await download).path());
  await page.getByRole('status').filter({hasText:'配准已载入'}).waitFor();
  assert.equal(await page.getByLabel('配准 x',{exact:true}).inputValue(),'74');
  await page.setViewportSize({width:390,height:844});
  assert.equal(await page.evaluate(()=>document.documentElement.scrollWidth),390);
  assert.deepEqual(errors,[]);
  console.log('PASS face/hair slots, three scales, PNG replacement, registration round-trip, narrow layout');
}finally{await browser.close()}
