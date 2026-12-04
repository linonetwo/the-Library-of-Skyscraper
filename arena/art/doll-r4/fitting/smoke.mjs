import assert from 'node:assert/strict';
import {mkdir} from 'node:fs/promises';
import {pathToFileURL} from 'node:url';
const {chromium}=await import(pathToFileURL(process.env.PLAYWRIGHT_MODULE));
await mkdir(new URL('./evidence/',import.meta.url),{recursive:true});
const browser=await chromium.launch({headless:true});
try{
  const page=await browser.newPage({viewport:{width:1440,height:1120}});
  const errors=[];page.on('pageerror',error=>errors.push(error.message));
  await page.goto(process.env.PREVIEW_URL||'http://127.0.0.1:5232/fitting/');
  await page.locator('.workspace[data-ready="true"]').waitFor();
  await page.getByLabel('显示脚锚 / 头长',{exact:true}).uncheck();
  // Exact compositing check: actual registered files, zero offsets, coat → face → hair.
  assert.equal(await page.locator('#large').evaluate(async canvas=>{
    const expected=document.createElement('canvas');expected.width=canvas.width;expected.height=canvas.height;
    const ctx=expected.getContext('2d');ctx.scale(canvas.width/360,canvas.height/480);
    for(const file of ['coat','face','hair']){
      const image=new Image();image.src=`../concept/face-c1/coat-paper/${file}-registered.png`;await image.decode();
      if(image.naturalWidth!==360||image.naturalHeight!==480)return false;
      ctx.drawImage(image,0,0,360,480);
    }
    const actual=canvas.getContext('2d').getImageData(0,0,canvas.width,canvas.height).data;
    return ctx.getImageData(0,0,expected.width,expected.height).data.every((value,i)=>value===actual[i]);
  }),true);
  const pixels=()=>page.locator('#large').evaluate(canvas=>{
    const data=canvas.getContext('2d').getImageData(0,0,canvas.width,canvas.height).data;
    return data.reduce((n,value,index)=>n+(index%4===3&&value>0?1:0),0);
  });
  const combined=await pixels();
  await page.screenshot({path:new URL('./evidence/try-on.png',import.meta.url).pathname,fullPage:true});
  await page.getByLabel('显示衣装',{exact:true}).uncheck();
  const head=await pixels();assert.ok(head<combined);
  await page.getByLabel('显示前发',{exact:true}).uncheck();
  const face=await pixels();assert.ok(face<head);
  await page.screenshot({path:new URL('./evidence/face-only.png',import.meta.url).pathname,fullPage:true});
  await page.getByLabel('显示脸部',{exact:true}).uncheck();assert.ok(await pixels()<face);
  await page.getByLabel('显示前发',{exact:true}).check();assert.ok(await pixels()<combined);
  await page.getByLabel('显示脸部',{exact:true}).check();assert.equal(await pixels(),head);
  await page.getByLabel('显示衣装',{exact:true}).check();assert.equal(await pixels(),combined);
  for(const [id,width,height] of [['large',540,720],['actual',117,156],['far',72,96]]){
    const box=await page.locator(`#${id}`).boundingBox();assert.equal(box.width,width);assert.equal(box.height,height);
  }
  const fixedSlots=await page.locator('#face-name, #hairFront-name').allTextContents();
  // A different PNG in the coat slot exercises replacement, not a new approved garment.
  await page.getByLabel('载入衣装 PNG',{exact:true}).setInputFiles(new URL('../concept/face-c1/coat-paper/face-registered.png',import.meta.url).pathname);
  await page.getByRole('status').filter({hasText:'face-registered.png'}).waitFor();
  assert.ok(await pixels()<combined);
  assert.deepEqual(await page.locator('#face-name, #hairFront-name').allTextContents(),fixedSlots);
  assert.equal(await page.locator('#active').inputValue(),'coat');
  assert.equal(await page.getByLabel('配准 x',{exact:true}).inputValue(),'0');
  await page.getByLabel('载入衣装 PNG',{exact:true}).setInputFiles(new URL('../concept/face-c1/coat-paper/coat-registered.png',import.meta.url).pathname);
  await page.getByRole('status').filter({hasText:'coat-registered.png'}).waitFor();
  assert.equal(await pixels(),combined);
  await page.getByLabel('配准 x',{exact:true}).fill('74');
  const download=page.waitForEvent('download');await page.getByRole('button',{name:'导出配准 JSON'}).click();
  await page.locator('#import').setInputFiles(await(await download).path());
  await page.getByRole('status').filter({hasText:'配准已载入'}).waitFor();
  assert.equal(await page.getByLabel('配准 x',{exact:true}).inputValue(),'74');
  await page.setViewportSize({width:390,height:844});
  assert.equal(await page.evaluate(()=>document.documentElement.scrollWidth),390);
  assert.deepEqual(errors,[]);
  console.log('PASS exact registered coat/face/hair composition, independent slots, three scales, coat replacement without changing face/hair, registration round-trip, narrow layout');
}finally{await browser.close()}
