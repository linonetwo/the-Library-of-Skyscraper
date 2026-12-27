import {build} from "esbuild";
import {copyFileSync, mkdirSync} from "node:fs";
import {resolve} from "node:path";
import {fileURLToPath} from "node:url";

const here = fileURLToPath(new URL(".", import.meta.url));
const out = resolve(process.argv[2] || "dist");
const assets = process.env.ARENA_NATIVE_ASSETS || resolve(here,"../../../native/assets");
mkdirSync(out,{recursive:true});
await build({entryPoints:[resolve(here,"scene.mjs")],outfile:resolve(out,"scene.js"),platform:"browser",bundle:true,format:"esm",minify:true});
copyFileSync(resolve(here,"index.html"),resolve(out,"index.html"));
for (const name of ["archive-bay.glb","gallery-lamp.glb","gallery-rail.glb"])
  copyFileSync(resolve(assets,name),resolve(out,name));
for (const name of ["hero","peer","overlay"])
  copyFileSync(resolve(assets,"hd2d",name+".png"),resolve(out,name+".png"));
for (const name of ["tall","small"])
  copyFileSync(resolve(here,"scale",name+".png"),resolve(out,name+".png"));
