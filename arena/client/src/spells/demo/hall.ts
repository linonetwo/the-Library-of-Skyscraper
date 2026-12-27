import { Sprite, Texture } from 'pixi.js';

/** Bake the stationary library once, leaving the live meshes in the Pixi scene. */
export function hall() {
  const canvas = document.createElement('canvas');
  canvas.width = 1120; canvas.height = 500;
  const c = canvas.getContext('2d')!;
  function rect(x:number,y:number,w:number,h:number,color:string) {
    c.fillStyle=color; c.fillRect(x,y,w,h);
  }
  function glow(x:number,y:number,r:number,color:string) {
    const g=c.createRadialGradient(x,y,0,x,y,r);
    g.addColorStop(0,color); g.addColorStop(1,'transparent');
    c.fillStyle=g; c.fillRect(x-r,y-r,2*r,2*r);
  }
  rect(0,0,1120,500,'#09131f');
  for(let x=0;x<1120;x+=140){
    c.save(); c.translate(x,0);
    c.beginPath(); c.moveTo(7,202); c.lineTo(7,97);
    c.quadraticCurveTo(7,45,70,10); c.quadraticCurveTo(133,45,133,97);
    c.lineTo(133,202); c.strokeStyle='#735233'; c.lineWidth=4; c.stroke(); c.clip();
    rect(0,0,140,210,'#19141d');
    for(let y=40;y<205;y+=34){
      for(let j=0;j<21;j++){
        const h=14+(j*17+y+x)%16;
        rect(6*j+8,y-h,5,h,['#513139','#244148','#675044','#353048'][(j*13+y+x/140)%4]);
        rect(6*j+8,y-h+4,5,1,'#977548');
      }
      rect(0,y,140,5,'#37262a'); rect(0,y,140,1,'#986837');
    }
    c.restore();
    rect(x-7,0,14,205,'#251c24'); rect(x-5,0,2,205,'#795439');
    if(x%280===0){
      rect(x,0,1,83,'#e3b66a'); rect(x-7,83,15,32,'#995d36');
      rect(x-5,86,11,25,'#fff1ad'); glow(x,98,86,'#ffac3ecc');
    }
  }
  rect(0,197,1120,15,'#211923'); rect(0,203,1120,2,'#9b6838');
  c.save(); c.beginPath(); c.rect(0,212,1120,290); c.clip();
  for(let i=-6;i<=6;i++) for(let j=-6;j<=6;j++){
    const x=560+128*(i-j),y=340+64*(i+j);
    c.beginPath(); c.moveTo(x-128,y); c.lineTo(x,y-64);
    c.lineTo(x+128,y); c.lineTo(x,y+64); c.closePath();
    c.fillStyle=(i+j)%2?'#183139':'#13272f'; c.fill();
    c.lineWidth=2; c.strokeStyle='#07191f'; c.stroke();
    c.lineWidth=.6; c.strokeStyle='#927347'; c.stroke();
    c.fillStyle='#b79656'; c.fillRect(x-3,y-3,6,6);
  }
  glow(560,310,590,'#32807d63');
  for(const x of [0,280,560,840,1120]) glow(x,222,96,'#f5a94d42');
  c.restore();
  const shade=c.createRadialGradient(560,275,180,560,275,620);
  shade.addColorStop(0,'#04091a33'); shade.addColorStop(1,'#030816ee');
  c.fillStyle=shade; c.fillRect(0,0,1120,500);
  for(let i=0;i<135;i++) glow(i*331%1120,i*i*113%480,1+i%4,'#ffdb84bb');
  return new Sprite(Texture.from(canvas));
}
