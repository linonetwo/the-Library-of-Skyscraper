import { inkStamp } from "../../../spells/programs";
import type { Brush } from "../art";

// One private texture source, never a second camera or a DOM overlay.
// Every hall shares the same 64 bounded slots (1280² RGBA, 6.25 MiB).
// Each slot is shaded on first use, only for an authorized visible phase.
const size = 160;
const vertex = `#version 300 es
out vec2 v;
void main(){
  vec2 p=vec2(gl_VertexID==1?3.:-1., gl_VertexID==2?3.:-1.);
  v=vec2(p.x,-p.y);
  gl_Position=vec4(p,0.,1.);
}`;
const fragment = `#version 300 es
precision highp float;
out vec4 result;
${inkStamp.replaceAll("gl_FragColor", "result")}`;

function program(gl: WebGL2RenderingContext) {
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
        throw Error(gl.getShaderInfoLog(shader) ?? "inkStamp");
    }
    gl.linkProgram(p);
    if (!gl.getProgramParameter(p, gl.LINK_STATUS))
      throw Error(gl.getProgramInfoLog(p) ?? "inkStamp");
    gl.useProgram(p);
    const band = gl.getUniformLocation(p, "uPhase");
    const time = gl.getUniformLocation(p, "uAge");
    const baked = new Set<number>();
    return (phase: number, age: number) => {
      const span = phase === 2 ? 0.42 : 1;
      const step = Math.min(15, Math.floor((16 * age) / span));
      const key = phase * 16 + step,
        x = (key % 8) * size,
        y = Math.floor(key / 8) * size;
      if (!baked.has(key)) {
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
    console.warn("inkStamp shaderFallback", error);
  }
}

function atlas() {
  const sheet = document.createElement("canvas");
  sheet.width = sheet.height = size * 8;
  const gl = sheet.getContext("webgl2", {
    preserveDrawingBuffer: true,
    depth: false,
    stencil: false,
    antialias: false,
  });
  let tile = gl && program(gl);
  sheet.addEventListener("webglcontextlost", (e) => {
    e.preventDefault();
    tile = null;
  });
  sheet.addEventListener("webglcontextrestored", () => {
    tile = gl && program(gl);
  });
  return (c: Brush, phase: number, age: number, w: number, h: number) => {
    if (!tile || gl?.isContextLost()) {
      c.canvas.dataset.shaderFallback = "ink-strike";
      if (phase === 2) return;
      c.save();
      c.scale(1, h / w);
      c.rotate(Math.PI / 4);
      c.strokeStyle = "#ffce79";
      c.lineWidth = 3;
      if (phase === 1) c.setLineDash([w / 3, w / 4]);
      c.strokeRect(-w / 2, -w / 2, w, w);
      c.restore();
      return;
    }
    if (c.canvas.dataset.shaderFallback) delete c.canvas.dataset.shaderFallback;
    const { x, y } = tile(phase, age);
    c.drawImage(
      sheet,
      x + 0.5,
      y + 0.5,
      size - 1,
      size - 1,
      -w,
      -h,
      w * 2,
      h * 2,
    );
  };
}
let draw: ReturnType<typeof atlas> | undefined;
export function pigment(
  c: Brush,
  phase: number,
  age: number,
  w: number,
  h = w,
) {
  (draw ??= atlas())(c, phase, age, w, h);
}
