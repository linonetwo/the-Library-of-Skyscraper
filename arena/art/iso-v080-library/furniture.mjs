import sharp from "sharp";

// Registration is picked on the source sheet (950px reference width), at the
// center of the legs/base on the ground plane, rather than at the alpha bottom.
export const furniture = [
  ["desk", 118, [117, 170], [1.15, .65], .77],
  ["books", 47, [354, 176], [.42, .32], .24],
  ["chest", 84, [596, 174], [.86, .55], .59],
  ["chair", 58, [846, 193], [.52, .58], .95],
  ["lantern", 76, [120, 437], [.49, .49], .97],
  ["planter", 70, [327, 412], [.59, .58], .79],
  ["lectern", 78, [596, 434], [.71, .55], 1.05],
  ["shelf", 99, [832, 439], [.85, .68], 1.65],
];

export async function furnitureSprites(source) {
  const { width, height } = await sharp(source).metadata();
  const factor = width / 950;
  return Promise.all(furniture.map(async ([id, size, foot, footprint, heightM], i) => {
    const left = Math.round((i % 4) * width / 4);
    const top = Math.round(Math.floor(i / 4) * height / 2);
    const w = Math.round((i % 4 + 1) * width / 4) - left;
    const h = Math.round((Math.floor(i / 4) + 1) * height / 2) - top;
    const rgba = await sharp(source).extract({ left, top, width: w, height: h }).ensureAlpha().raw().toBuffer();
    let x0=w, x1=0, y0=h, y1=0;
    for (let y=0; y<h; y++) for (let x=0; x<w; x++) {
      const k=(y*w+x)*4;
      const [r,g,b]=[rgba[k],rgba[k+1],rgba[k+2]];
      const spill=Math.min(r,b)-g;
      const a=1-Math.max(0,Math.min(1,(spill-28)/96));
      rgba[k+3]=Math.round(255*a);
      if (a>0 && a<1) {
        rgba[k]=Math.min(r,g+30);
        rgba[k+2]=Math.min(b,g+30);
      }
      if (a>.24) {x0=Math.min(x0,x);x1=Math.max(x1,x);y0=Math.min(y0,y);y1=Math.max(y1,y);}
    }
    const ratio=size/(x1-x0+1);
    const sprite=await sharp(rgba,{raw:{width:w,height:h,channels:4}})
      .extract({left:x0,top:y0,width:x1-x0+1,height:y1-y0+1})
      .resize({width:size}).png().toBuffer({resolveWithObject:true});
    const footX=Math.round((foot[0]*factor-left-x0)*ratio);
    const footY=Math.round((foot[1]*factor-top-y0)*ratio);
    const canvas=[128,200];
    return {
      key:"library-"+id, canvas, pivot:[64,172], footprint, heightM,
      part:{input:sprite.data,left:64-footX,top:172-footY},
      ...(id==="lantern"?{emitter:{corePx:[63,119],heightM:53/78.384}}:{}),
    };
  }));
}
