import type { Brush } from "./art";
import { inkStamp } from "../../spells/programs";
import { foldPages } from "./blink/foldPages";
import { tensionNet } from "./net/tensionNet";

const programs = {
  "ink-strike": inkStamp,
  blink: foldPages,
  "slow-net": tensionNet,
};
const base = { "ink-strike": 0, blink: 64, "slow-net": 128 };
type Skill = keyof typeof programs;
const size = 160;
const vertex = `#version 300 es
out vec2 v;
void main(){
  vec2 p=vec2(gl_VertexID==1?3.:-1., gl_VertexID==2?3.:-1.);
  v=vec2(p.x,-p.y);
  gl_Position=vec4(p,0.,1.);
}`;

function compile(gl: WebGL2RenderingContext, skill: Skill) {
  const fragment = `#version 300 es
precision highp float;
out vec4 result;
${programs[skill].replaceAll("gl_FragColor", "result")}`;
  const p = gl.createProgram()!;
  try {
    for (const [type, src] of [
      [gl.VERTEX_SHADER, vertex],
      [gl.FRAGMENT_SHADER, fragment],
    ] as const) {
      const shader = gl.createShader(type)!;
      gl.shaderSource(shader, src);
      gl.compileShader(shader);
      gl.attachShader(p, shader);
      gl.deleteShader(shader);
      if (!gl.getShaderParameter(shader, gl.COMPILE_STATUS))
        throw Error(gl.getShaderInfoLog(shader) ?? skill);
    }
    gl.linkProgram(p);
    if (!gl.getProgramParameter(p, gl.LINK_STATUS))
      throw Error(gl.getProgramInfoLog(p) ?? skill);
    const band = gl.getUniformLocation(p, "uPhase");
    const time = gl.getUniformLocation(p, "uAge");
    const baked = new Set<number>();
    return (phase: number, age: number) => {
      const span = skill === "ink-strike" && phase === 2 ? 0.42 : 1;
      const step = Math.min(15, Math.floor((16 * age) / span));
      const key = base[skill] + phase * 16 + step;
      const x = (key % 12) * size,
        y = Math.floor(key / 12) * size;
      if (!baked.has(key)) {
        gl.useProgram(p);
        gl.viewport(x, gl.drawingBufferHeight - y - size, size, size);
        gl.uniform1f(band, phase);
        gl.uniform1f(time, (step * span) / 16);
        gl.drawArrays(gl.TRIANGLES, 0, 3);
        baked.add(key);
      }
      return { x, y };
    };
  } catch (error) {
    gl.deleteProgram(p);
    console.warn(skill, "shaderFallback", error);
  }
}

// One offscreen texture source, not a second scene or a screen overlay.
// 12 × 12 cells (14.1 MiB RGBA), both dimensions below 2048. Compile only
// the requested program; a failed link cannot disable the other spell.
function atlas() {
  const sheet = document.createElement("canvas");
  sheet.width = size * 12;
  sheet.height = size * 12;
  const gl = sheet.getContext("webgl2", {
    preserveDrawingBuffer: true,
    depth: false,
    stencil: false,
    antialias: false,
  });
  const cache = new Map<Skill, ReturnType<typeof compile>>();
  sheet.addEventListener("webglcontextlost", (e) => {
    e.preventDefault();
    cache.clear();
  });
  sheet.addEventListener("webglcontextrestored", () => cache.clear());
  return (skill: Skill, phase: number, age: number) => {
    if (!gl || gl.isContextLost()) return;
    if (!cache.has(skill)) cache.set(skill, compile(gl, skill));
    const slot = cache.get(skill)?.(phase, age);
    if (slot) return { sheet, ...slot };
  };
}

let draw: ReturnType<typeof atlas> | undefined;
export function tile(
  c: Brush,
  skill: Skill,
  phase: number,
  age: number,
  w: number,
  h: number,
) {
  const slot = (draw ??= atlas())(skill, phase, age);
  if (!slot) {
    c.canvas.dataset.shaderFallback = skill;
    return false;
  }
  if (c.canvas.dataset.shaderFallback === skill)
    delete c.canvas.dataset.shaderFallback;
  c.drawImage(
    slot.sheet,
    slot.x + 0.5,
    slot.y + 0.5,
    size - 1,
    size - 1,
    -w,
    -h,
    w * 2,
    h * 2,
  );
  return true;
}
