import fs from 'node:fs';
import path from 'node:path';
import {createHash} from 'node:crypto';
import {fileURLToPath} from 'node:url';
import pngjs from 'pngjs';
const {PNG} = pngjs;
const sha = bytes => createHash('sha256').update(bytes).digest('hex');

function integerRect(rect, label) {
  if (!Array.isArray(rect) || rect.length !== 4 || !rect.every(Number.isInteger) || rect[0] < 0 || rect[1] < 0 || rect[2] <= 0 || rect[3] <= 0) throw Error(`${label} must be [x,y,width,height] with nonnegative origin and positive size`);
}
function validate(m) {
  if (m.schema !== 'arena-r4-registration-v1') throw Error('unsupported schema');
  if (!Array.isArray(m.canvas) || m.canvas.length !== 2 || !m.canvas.every(n => Number.isInteger(n) && n > 0 && n <= 4096)) throw Error('invalid canvas');
  const point = p => Array.isArray(p) && p.length === 2 && p.every(Number.isFinite) && p[0] >= 0 && p[0] <= m.canvas[0] && p[1] >= 0 && p[1] <= m.canvas[1];
  if (!m.anchors || !['groundAnchor','crown','chin'].every(k => point(m.anchors[k])) || !['shoulders','hips'].every(k => Array.isArray(m.anchors[k]) && m.anchors[k].length === 2 && m.anchors[k].every(point))) throw Error('groundAnchor, crown, chin, shoulders and hips anchors required');
  const height = m.anchors.chin[1] - m.anchors.crown[1];
  if (height <= 0 || Math.abs((m.anchors.groundAnchor[1]-m.anchors.crown[1])/height-4) > 0.25) throw Error('ground-to-crown must be approximately four head lengths');
  if (!Array.isArray(m.layers) || !m.layers.length) throw Error('layers required');
  const ids = new Set();
  for (const layer of m.layers) {
    if (!/^[a-z0-9][a-z0-9-]*$/.test(layer.id) || ids.has(layer.id)) throw Error('layer ids must be unique safe lowercase identifiers');
    ids.add(layer.id);
    if (typeof layer.source !== 'string' || !layer.source) throw Error(`source required: ${layer.id}`);
    integerRect(layer.crop, `${layer.id}.crop`); integerRect(layer.dest, `${layer.id}.dest`);
    if (layer.dest[0]+layer.dest[2] > m.canvas[0] || layer.dest[1]+layer.dest[3] > m.canvas[1]) throw Error(`destination outside canvas: ${layer.id}`);
  }
}

// Bilinear resampling in premultiplied alpha, clamped within the source crop.
function register(src, crop, dest, width, height) {
  const [sx,sy,sw,sh]=crop, [dx,dy,dw,dh]=dest;
  if (sx+sw > src.width || sy+sh > src.height) throw Error('crop outside source');
  const out = new PNG({width,height}); out.data.fill(0);
  for (let y=0;y<dh;y++) for (let x=0;x<dw;x++) {
    const fx=Math.max(0,Math.min(sw-1,(x+.5)*sw/dw-.5)), fy=Math.max(0,Math.min(sh-1,(y+.5)*sh/dh-.5));
    const ix=Math.floor(fx), iy=Math.floor(fy), tx=fx-ix, ty=fy-iy;
    let alpha=0, rgb=[0,0,0];
    for (let j=0;j<2;j++) for (let i=0;i<2;i++) {
      const px=sx+Math.min(sw-1,ix+i), py=sy+Math.min(sh-1,iy+j), off=(py*src.width+px)*4;
      const weight=(i?tx:1-tx)*(j?ty:1-ty), a=src.data[off+3]/255;
      alpha+=a*weight; for(let c=0;c<3;c++) rgb[c]+=src.data[off+c]*a*weight;
    }
    const off=((dy+y)*width+dx+x)*4;
    if(alpha>0) for(let c=0;c<3;c++) out.data[off+c]=Math.round(rgb[c]/alpha);
    out.data[off+3]=Math.round(alpha*255);
  }
  return out;
}
function over(dst, src) {
  for(let i=0;i<dst.data.length;i+=4) {
    const a=src.data[i+3]/255, b=dst.data[i+3]/255, out=a+b*(1-a);
    if(out>0) for(let c=0;c<3;c++) dst.data[i+c]=Math.round((src.data[i+c]*a+dst.data[i+c]*b*(1-a))/out);
    dst.data[i+3]=Math.round(out*255);
  }
}

/** Write only into a caller-selected output directory; never write over source art. */
export function build(manifestPath, outputDir) {
  const m=JSON.parse(fs.readFileSync(manifestPath,'utf8')); validate(m);
  const base=path.dirname(path.resolve(manifestPath)), out=path.resolve(outputDir);
  const sources=m.layers.map(layer=>path.resolve(base,layer.source));
  if (sources.some(source=>source===out || source.startsWith(out+path.sep))) throw Error('output directory contains an input source');
  fs.mkdirSync(out,{recursive:true});
  const preview=new PNG({width:m.canvas[0],height:m.canvas[1]}); preview.data.fill(0);
  fs.mkdirSync(path.join(out,'layers'),{recursive:true});
  const records=[];
  for(const [index,layer] of m.layers.entries()) {
    const bytes=fs.readFileSync(sources[index]), source=PNG.sync.read(bytes);
    if(layer.expectedSourceSha256 && layer.expectedSourceSha256 !== sha(bytes)) throw Error(`source SHA-256 mismatch: ${layer.id}`);
    const registered=register(source,layer.crop,layer.dest,...m.canvas);
    const filename=`layers/${layer.id}.png`, encoded=PNG.sync.write(registered);
    fs.writeFileSync(path.join(out,filename),encoded); over(preview,registered);
    records.push({...layer,sourceSize:[source.width,source.height],sourceSha256:sha(bytes),output:filename,outputSha256:sha(encoded)});
  }
  const previewBytes=PNG.sync.write(preview); fs.writeFileSync(path.join(out,'preview.png'),previewBytes);
  const result={...m,layers:records,preview:{path:'preview.png',sha256:sha(previewBytes)}};
  fs.writeFileSync(path.join(out,'registration.json'),JSON.stringify(result,null,2)+'\n');
  return result;
}
if (process.argv[1] && path.resolve(process.argv[1]) === fileURLToPath(import.meta.url)) {
  if (process.argv.length !== 4) { console.error('Usage: node register.mjs INPUT.json OUTPUT_DIR'); process.exitCode=2; }
  else try { build(process.argv[2],process.argv[3]); } catch(error) { console.error(error.message); process.exitCode=1; }
}
