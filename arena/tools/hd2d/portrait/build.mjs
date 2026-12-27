import {readFileSync,writeFileSync,mkdirSync} from 'node:fs';
import {join} from 'node:path';
const out=process.argv[2];
if(!out)throw Error('node build.mjs <output directory>');
const read=name=>readFileSync(new URL(name,import.meta.url),'utf8');
const png=readFileSync(new URL('atlas.png',import.meta.url)).toString('base64');
const page=read('demo.html').replace('/* plugin */',()=>read('portrait.js'))
  .replace('/* model */',read('portrait.json')).replace('/* png */',png);
mkdirSync(out,{recursive:true});
writeFileSync(join(out,'index.html'),page);
