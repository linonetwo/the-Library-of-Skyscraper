// Stateless sampler: affine columns [a,b,c,d,tx,ty] map local sprite pixels
// to portrait pixels (top left, Y down). No hierarchy needed by the consumer.
export function sample(model, ms, options={}) {
  const {look=0, blink=true, speaking=false, expression='smile', static:still=false}=options;
  const t=still?0:ms/1000;
  const breath=Math.sin(t*1.92);
  const lift=-3.1*breath;
  const angle=.018*Math.sin(t*1.47)+.009*breath;
  const x=1.8*Math.sin(t*1.6);
  const sway=still?0:.044*Math.sin(t*1.92-.72)+.014*Math.sin(t*3.7);
  const cycle=(t+2.18)%3.61;
  const lid=still?0:typeof blink==='number'?blink:
    blink&&cycle<.2?(cycle<.046||cycle>.145?1:2):0;
  const gaze=Math.sign(look);
  const mood=['calm','joy'].includes(expression)?expression:'smile';
  const mouth=still?0:typeof speaking==='number'?speaking:
    speaking?[1,2,3,1,0,2,1,3,2,0,1,2,0,0][Math.floor(t*10)%14]:0;
  const layers=[];
  function add(id,matrix) {
    const [u,v,w,h,px,py]=model.frames[id];
    const [a,b,c,d,e,f]=matrix;
    layers.push({id,rect:[u,v,w,h],matrix:[a,b,c,d,e+a*px+c*py,f+b*px+d*py]});
  }
  // Stretch only the upper torso between collar and fixed belt.
  const k=1-lift/320;
  add('body',[1,0,0,k,0,542*(1-k)]);
  const upper=layers[0];
  const cut=542-model.frames.body[5];
  const [u,v,w,h]=upper.rect;
  upper.rect[3]=cut;
  layers.push({id:'base',rect:[u,v+cut,w,h-cut],matrix:[1,0,0,1,model.frames.body[4],542]});
  const a=Math.cos(angle), b=Math.sin(angle);
  const head=[a,b,-b,a,485+x-a*485+b*232,232+lift-b*485-a*232];
  add('head',head);
  for(const [id,y,factor] of [['left',135,1],['right',108,.72]]){
    const s=sway*factor;
    add(id,[a,b,a*s-b,b*s+a,head[4]-a*s*y,head[5]-b*s*y]);
  }
  if(lid||gaze||mood==='joy')add(`eyes${gaze}:${mood==='joy'?2:lid}`,head);
  if(mouth||mood!=='smile')add(`${mood}:${mouth}`,head);
  return layers;
}

export async function createPortrait(canvas,model,source=model.image){
  const image=new Image();
  image.src=source;
  await image.decode();
  const ctx=canvas.getContext('2d');
  return function draw(ms,options){
    ctx.resetTransform();
    ctx.clearRect(0,0,canvas.width,canvas.height);
    const layers=sample(model,ms,options);
    for(const {rect,matrix} of layers){
      ctx.setTransform(...matrix);
      ctx.drawImage(image,...rect,0,0,rect[2],rect[3]);
    }
    ctx.resetTransform();
    return layers;
  };
}
