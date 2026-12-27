import {createRequire} from 'node:module';
import {pathToFileURL} from 'node:url';
import {resolve} from 'node:path';
import {strict as assert} from 'node:assert';
import {writeFileSync} from 'node:fs';
import {spawn} from 'node:child_process';
import {once} from 'node:events';
import {sample} from './portrait.js';
import model from './portrait.json' with {type:'json'};

const [file,out]=process.argv.slice(2);
const options={static:true,look:-1,speaking:true};
assert.deepEqual(sample(model,0,options),sample(model,1810,options));
assert.equal(sample(model,1500).at(-1).id,'eyes0:2');
for(const expression of ['joy','smile','calm'])for(const look of [-1,0,1])
  for(let blink=0;blink<3;blink++)for(let speaking=0;speaking<4;speaking++)
    for(const layer of sample(model,750,{expression,look,blink,speaking}))
      assert(layer.matrix.every(Number.isFinite));

const {chromium}=createRequire(import.meta.url)('playwright-core');
const browser=await chromium.launch({executablePath:process.env.CHROME});
try{
  const page=await browser.newPage({viewport:{width:1120,height:800}});
  const errors=[];
  page.on('pageerror',e=>errors.push(e.message));
  await page.addInitScript(()=>{
    window.requestAnimationFrame=fn=>{window.frame=fn;return 1};
    window.now=0;
    performance.now=()=>window.now;
  });
  await page.goto(pathToFileURL(resolve(file)).href);
  await page.waitForFunction(()=>!!window.frame,null,{polling:50});
  const tick=ms=>page.evaluate(ms=>window.frame(window.now=ms),ms);
  const click=id=>page.locator('#'+id).evaluate(e=>e.click());
  const pixels=()=>page.locator('canvas').evaluate(c=>c.toDataURL());
  const snap=name=>page.screenshot({path:`${out}/${name}.png`});
  assert.deepEqual(errors,[]);
  await tick(1650);
  await snap('dialogue');
  writeFileSync(`${out}/layer-check.png`,Buffer.from((await pixels()).split(',')[1],'base64'));
  await click('line');
  await tick(2400);
  assert.equal(await page.inputValue('#mood'),'calm');
  await click('still');
  await tick(2450);
  const still=await pixels();
  await click('talk');
  assert.equal(still,await pixels());
  await page.setViewportSize({width:390,height:844});
  await snap('mobile');
  assert(await page.evaluate(()=>document.body.scrollWidth<=innerWidth));
  await click('still');
  await tick(3000);
  assert.notEqual(still,await pixels());
  await click('talk');
  await page.setViewportSize({width:960,height:720});
  if(process.env.RECORD){
    await page.reload();
    await page.waitForFunction(()=>!!window.frame,null,{polling:50});
    const enc=spawn(process.env.RECORD,['-y','-loglevel','error','-f','image2pipe','-framerate','16',
      '-i','-','-pix_fmt','yuv420p','-c:v','libx264','-threads','2','-crf','16','-movflags','+faststart',
      `${out}/dialogue.mp4`],{stdio:['pipe','ignore','inherit']});
    const done=once(enc,'close');
    for(let i=0;i<160;i++){
      if(i&&i%40===0)await click('line');
      await tick(i*62.5);
      if(i===24||i===85)await snap(i===24?'blink':'joy');
      if(!enc.stdin.write(await page.screenshot({type:'jpeg',quality:94})))await once(enc.stdin,'drain');
    }
    enc.stdin.end();
    assert.equal((await done)[0],0);
  }
  assert.deepEqual(errors,[]);
  console.log('Sampler, dialogue, static, mobile and resume OK');
}finally{await browser.close()}
