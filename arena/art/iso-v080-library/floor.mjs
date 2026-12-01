import sharp from "sharp";

const materials=["limestone","sandstone","travertine","slate","timber","jade"];
export async function floorSprites(source) {
  const {width,height} = await sharp(source).metadata();
  return Promise.all(materials.flatMap((id,i)=>[0,1,2].map(async variant=>{
    const col=i%3,row=Math.floor(i/3);
    const w=Math.floor(width/3), h=Math.floor(height/2);
    const size=Math.floor(Math.min(w,h)*.60);
    const left=col*w+Math.floor(w*(.08+variant*.12));
    const top=row*h+Math.floor(h*(.12+(variant%2)*.12));
    const tex=await sharp(source).extract({left,top,width:size,height:size}).resize(160,160).removeAlpha().raw().toBuffer();
    const raw=Buffer.alloc(128*64*4);
    for(let y=0;y<64;y++) for(let x=0;x<128;x++) {
      const sy=(y+.5)/64, sx=(x+.5)/128-.5;
      const u=sy+sx, v=sy-sx;
      const idx=(y*128+x)*4;
      const edge=Math.min(u,1-u,v,1-v);
      // Supersampled coverage at exact 128 x 64 vertices; grisaille seams are grout, not sun.
      let a=0;
      for(let iy=0;iy<4;iy++) for(let ix=0;ix<4;ix++){
        const xx=(x+(ix+.5)/4)/128-.5, yy=(y+(iy+.5)/4)/64;
        if(yy+xx>=0&&yy+xx<1&&yy-xx>=0&&yy-xx<1)a+=1;
      }
      if(!a)continue;
      const u8=Math.max(0,Math.min(159,Math.floor(u*160))), v8=Math.max(0,Math.min(159,Math.floor(v*160)));
      const ti=(v8*160+u8)*3;
      for(let c=0;c<3;c++)raw[idx+c]=Math.round(tex[ti+c]*(edge<.013?.82:edge<.023?.94:1));
      raw[idx+3]=Math.round(255*a/16);
    }
    return { key:"library-"+id+"-"+variant,canvas:[128,64],pivot:[64,32],
      part:{input:await sharp(raw,{raw:{width:128,height:64,channels:4}}).png().toBuffer(),left:0,top:0} };
  })));
}
