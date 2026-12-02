const fs=require('node:fs'),path=require('node:path');
const {createRequire}=require('node:module');
const {chromium}=createRequire(path.resolve(__dirname,'../../../e2e/package.json'))('playwright-core');
(async()=>{const dir=__dirname,out=path.join(dir,'registered');fs.mkdirSync(out,{recursive:true});const names=['base','hair-bob','hair-bun','mantle'];
const src=names.map(n=>'data:image/png;base64,'+fs.readFileSync(path.join(dir,n+'.png')).toString('base64'));
const browser=await chromium.launch({args:['--no-sandbox']});const page=await browser.newPage();
const imgs=await page.evaluate(async(src)=>{const inputs=await Promise.all(src.map(s=>new Promise(r=>{const i=new Image;i.onload=()=>r(i);i.src=s})));
const canvas=(w,h)=>Object.assign(document.createElement('canvas'),{width:w,height:h});
const layers=inputs.map((im,k)=>{const raw=canvas(450,940),c=raw.getContext('2d');c.translate(70,35);
const placements=[[0,0,284,873],[-47,-17,301,281],[-6,-14,310,249],[17,192,267,222]];
c.drawImage(im,...placements[k]);if(k===3){
 // The neckline is behind the jaw; let the original silhouette occlude the far collar.
 c.globalCompositeOperation='destination-out';c.beginPath();c.moveTo(-25,-25);c.lineTo(258,-25);c.lineTo(258,159);c.lineTo(210,199);c.lineTo(190,212);c.lineTo(126,235);c.lineTo(88,250);c.lineTo(59,247);c.lineTo(26,222);c.lineTo(-25,223);c.closePath();c.fill();
}
const target=canvas(360,480),g=target.getContext('2d');g.imageSmoothingQuality='high';
// Top of bare skull to chin = 249 source px; compressed head region gives ~4 heads.
g.drawImage(raw,0,0,450,285,70,8,225,118);g.drawImage(raw,0,285,450,655,70,126,225,334.5);return target});
const sheet=canvas(720,960),sc=sheet.getContext('2d');for(let j=0;j<4;j++){const x=(j%2)*360,y=Math.floor(j/2)*480;sc.fillStyle=j%2?'#c8bba5':'#d4c9b7';sc.fillRect(x,y,360,480);sc.drawImage(layers[0],x,y);if(j>=2)sc.drawImage(layers[3],x,y);sc.drawImage(layers[1+j%2],x,y)}
return [...layers,sheet].map(c=>c.toDataURL().split(',')[1]);},src);
[...names,'contact'].forEach((n,k)=>fs.writeFileSync(path.join(out,n+'.png'),Buffer.from(imgs[k],'base64')));await browser.close()})().catch(e=>{console.error(e);process.exit(1)});
