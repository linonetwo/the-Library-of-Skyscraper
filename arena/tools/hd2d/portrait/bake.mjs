// Authoring only. Run with the repository's playwright-core and a local Chrome.
import {createRequire} from 'node:module';
import {readFileSync, writeFileSync} from 'node:fs';
const {chromium}=createRequire(import.meta.url)('playwright-core');
const browser=await chromium.launch({executablePath:process.env.CHROME});
try {
  const page=await browser.newPage();
  const {png,model}=await page.evaluate(async src=>{
    const img=new Image();
    img.src=src;
    await img.decode();
    if(img.width!==1024||img.height!==1536) throw Error('Expected A.png at original resolution');
    function surface(w,h){
      const canvas=document.createElement('canvas');
      canvas.width=w; canvas.height=h;
      return canvas.getContext('2d',{willReadFrequently:true});
    }
    const art=surface(1024,1536);
    art.drawImage(img,0,0);
    const pixels=art.getImageData(0,0,1024,1536), d=pixels.data;
    // Protect the raised sleeve, including its lightest silk. The narrow
    // outline outside this inset stays available for paper decontamination.
    const sleeve=new Path2D('M566 295 Q589 280 605 305 Q618 325 626 400 L648 433 L595 465Z');
    // Near-white paper, including enclosed gaps. Protect sclera and highlights.
    const seen=new Uint8Array(d.length/4), queue=[];
    function visit(i,threshold){
      if(i<0||i>=d.length||seen[i/4])return;
      const x=(i/4)%1024,y=i>>12;
      if(x>440&&x<556&&y>126&&y<184)return;
      if(x>=566&&x<=738&&y>=285&&y<=557&&art.isPointInPath(sleeve,x,y))return;
      const light=Math.min(d[i],d[i+1],d[i+2]);
      if(light<threshold)return;
      if(Math.max(d[i],d[i+1],d[i+2])-light>23)return;
      seen[i/4]=1;
      if(light>160)queue.push(i);
      const a=Math.min(1,(234-light)/175);
      d[i+3]=255*Math.max(0,a);
      if(a>0) for(let j=i;j<i+3;j++) d[j]=255-(255-d[j])/a;
    }
    for(let i=0;i<d.length;i+=4)visit(i,249);
    while(queue.length){
      const i=queue.pop();
      visit(i-4,60);visit(i+4,60);visit(i-4096,60);visit(i+4096,60);
    }
    art.putImageData(pixels,0,0);
    const atlas=surface(1024,1360), frames={};
    function save(name,x,y,w,h,u,v,edit=()=>{}){
      const c=surface(w,h);
      c.translate(-x,-y);
      c.drawImage(art.canvas,0,0);
      edit(c);
      atlas.drawImage(c.canvas,u,v);
      frames[name]=[u,v,w,h,x,y];
    }
    function mask(c,path){
      c.globalCompositeOperation='destination-in';
      c.fill(new Path2D(path));
    }
    save('body',230,222,640,1310,0,0,c=>mask(c,'M459 222 L513 232 V242 L530 250 L640 256 H880 V1536 H230 V256 H436 L459 242Z'));
    save('head',310,8,310,249,680,0,c=>mask(c,'M310 8 H620 V103 L575 125 L568 198 L535 239 L513 240 L458 237 L436 226 L405 199 L390 146 L310 130Z'));
    // Overlap the inner edges in solid hair; rotate only the free ends.
    save('left',310,110,150,147,680,260,c=>mask(c,'M310 119 L391 129 L414 163 L415 194 L458 219 V246 L445 244 V257 H310Z'));
    save('right',520,80,100,167,840,260,c=>mask(c,'M620 83 L565 108 L559 187 Q556 205 523 237 L526 241 L544 247 H620Z'));
    function paint(c,path,color,width=0){
      const p=new Path2D(path);
      if(width){c.strokeStyle=color;c.lineWidth=width;c.stroke(p)}
      else {c.fillStyle=color;c.fill(p)}
    }
    const eyes=[
      ['M457 162 Q472 147 491 153 Q496 159 491 169 Q471 180 457 162',458,493,176,5],
      ['M530 152 Q543 130 552 139 L551 157 Q534 166 530 152',530,551,163,3]
    ];
    function eyeEdit(c,gaze,lid){
      for(const [shape,start,end,bottom,shift] of eyes){
        if(gaze){
          c.save(); c.clip(new Path2D(shape));
          c.fillStyle='#f9ecdf';c.fillRect(start,bottom-27,end-start,27);
          c.drawImage(art.canvas,start,bottom-27,end-start,27,start+shift*gaze,bottom-27,end-start,27);
          c.restore();
        }
      }
      if(!lid)return;
      const skin=c.createLinearGradient(0,140,0,177);
      skin.addColorStop(0,'#ffddc2');skin.addColorStop(1,'#ffd1b5');
      paint(c,'M448 163 L449 154 L457 153 Q478 141 493 147 L500 157 L494 160 Q498 178 470 175 Q453 171 448 163 M528 154 Q531 127 555 130 L556 138 L552 161 Q530 168 528 154',skin);
      if(lid===1){
        c.drawImage(art.canvas,448,146,50,29,448,159,50,15);
        c.drawImage(art.canvas,529,130,26,31,529,144,26,17);
      }else{
        paint(c,'M448 161 L457 163 L454 159 Q470 172 493 162 Q476 176 457 166 L451 166 L455 165Z M530 153 Q543 155 553 144 L552 148 L557 145 L552 151 Q540 160 530 153','#371e19');
        paint(c,'M460 158 Q474 153 487 156 M532 148 Q539 142 548 141','#c18268',.8);
      }
    }
    for(let g=-1;g<=1;g++)for(let l=0;l<=2;l++){
      save(`eyes${g}:${l}`,445,128,115,52,660+120*(g+1),440+l*56,c=>eyeEdit(c,g,l));
    }
    for(const [row,mood] of ['smile','calm','joy'].entries()){
      for(let n=0;n<4;n++)save(`${mood}:${n}`,498,193,40,27,665+n*46,620+row*32,c=>{
        if(!n&&row===0)return;
        c.drawImage(art.canvas,502,194,33,5,502,199,33,14);
        c.translate(518,205);c.rotate(-.14);
        const w=[14,10,15][row]-(n===1?3:0),h=[0,4,7,10][n];
        const top=row===1?-2:3;
        const line=`M${-w} -2 Q0 ${top} ${w} -2`;
        if(!n){paint(c,line,'#6c3023',1.3);return}
        const shape=line+` Q0 ${top+h*2} ${-w} -2Z`;
        paint(c,shape,'#813633');
        c.save();c.clip(new Path2D(shape));
        paint(c,'M-10 10 Q-4 0 10 5 V12 H-10Z','#e88577');
        if(n>1)paint(c,line+` Q0 ${top+4} ${-w} -2Z`,'#fff2e5');
        c.restore();paint(c,shape,'#692e22',1);
      });
    }
    return {png:atlas.canvas.toDataURL().split(',')[1],model:{version:1,image:'atlas.png',size:[1024,1536],frames}};
  },'data:image/png;base64,'+readFileSync(process.argv[2]).toString('base64'));
  writeFileSync('atlas.png',Buffer.from(png,'base64'));
  writeFileSync('portrait.json',JSON.stringify(model,null,2)+'\n');
} finally {await browser.close()}
