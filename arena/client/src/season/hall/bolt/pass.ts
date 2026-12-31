import type { Brush } from "../art";
import { project, rise, type HallView } from "../model";
import { solids, type Cut, type Piece } from "./depth";
import { vertex, quillFlight } from "./quillFlight";
import { ribbon } from "./ribbon";
import type { Flight } from "./segments";

// Bounded local world pass, not another visible canvas or a slot in the
// three flat spell atlases. The target is shared and cleared between draws.
const size = 768,
  half = 96;
let renderer: ReturnType<typeof program> | null | undefined;
let gl: WebGL2RenderingContext | null | undefined;

export function quillPass(c: Brush) {
  if (gl === undefined) {
    const canvas = document.createElement("canvas");
    canvas.width = canvas.height = size;
    gl = canvas.getContext("webgl2", { depth: true, antialias: false });
    canvas.addEventListener("webglcontextlost", (e) => {
      e.preventDefault();
      renderer = undefined;
    });
    canvas.addEventListener("webglcontextrestored", () => {
      renderer = undefined;
    });
  }
  if (gl && !gl.isContextLost()) {
    if (renderer === undefined) {
      try {
        renderer = program(gl);
      } catch (e) {
        renderer = null;
        console.warn("quillFlight shaderFallback", e);
      }
    }
    if (renderer) {
      if (c.canvas.dataset.shaderFallback === "folio-bolt")
        delete c.canvas.dataset.shaderFallback;
      return renderer;
    }
  }
  c.canvas.dataset.shaderFallback = "folio-bolt";
}
type Scene = {
  view: HallView;
  active: number;
  pieces: Piece[];
  railings: number[];
  cut?: Cut;
  window?: Cut;
};

function program(gl: WebGL2RenderingContext) {
  const p = gl.createProgram()!;
  try {
    for (const [type, source] of [
      [gl.VERTEX_SHADER, vertex],
      [gl.FRAGMENT_SHADER, quillFlight],
    ] as const) {
      const shader = gl.createShader(type)!;
      gl.shaderSource(shader, source);
      gl.compileShader(shader);
      gl.attachShader(p, shader);
      gl.deleteShader(shader);
      if (!gl.getShaderParameter(shader, gl.COMPILE_STATUS))
        throw Error(gl.getShaderInfoLog(shader) ?? "quillFlight");
    }
    gl.linkProgram(p);
    if (!gl.getProgramParameter(p, gl.LINK_STATUS))
      throw Error(gl.getProgramInfoLog(p) ?? "quillFlight");
  } catch (error) {
    gl.deleteProgram(p);
    throw error;
  }
  gl.useProgram(p);
  const uniform = (name: string) => gl.getUniformLocation(p, name);
  const projection = uniform("uProject"),
    roof = uniform("uRoof"),
    slice = uniform("uSlice"),
    opening = uniform("uWindow");
  const phase = uniform("uPhase"),
    age = uniform("uAge"),
    seed = uniform("uSeed"),
    strength = uniform("uStrength");
  const from = uniform("uFrom"),
    to = uniform("uTo"),
    time = uniform("uT");
  const textures = new WeakMap<Piece["image"], WebGLTexture>();
  const digits = document.createElement("canvas");
  digits.width = 128;
  digits.height = 64;
  const pen = digits.getContext("2d")!;
  let lastDamage = 0;
  const buffer = gl.createBuffer();
  gl.bindBuffer(gl.ARRAY_BUFFER, buffer);
  gl.enableVertexAttribArray(0);
  gl.enable(gl.DEPTH_TEST);
  gl.depthFunc(gl.LEQUAL);
  gl.blendFunc(gl.ONE, gl.ONE_MINUS_SRC_ALPHA);

  function mesh(data: Float32Array, strip: boolean) {
    gl.bufferData(gl.ARRAY_BUFFER, data, gl.STREAM_DRAW);
    gl.vertexAttribPointer(0, 3, gl.FLOAT, false, strip ? 20 : 12, 0);
    if (strip) {
      gl.enableVertexAttribArray(1);
      gl.vertexAttribPointer(1, 2, gl.FLOAT, false, 20, 12);
      gl.drawArrays(gl.TRIANGLE_STRIP, 0, 4);
    } else {
      gl.disableVertexAttribArray(1);
      gl.drawArrays(gl.TRIANGLES, 0, data.length / 3);
    }
  }
  function cel({ image, vertices }: Piece) {
    const cached = textures.get(image);
    if (cached) gl.bindTexture(gl.TEXTURE_2D, cached);
    else {
      const texture = gl.createTexture()!;
      textures.set(image, texture);
      gl.bindTexture(gl.TEXTURE_2D, texture);
      gl.texParameteri(gl.TEXTURE_2D, gl.TEXTURE_MIN_FILTER, gl.LINEAR);
      gl.texParameteri(gl.TEXTURE_2D, gl.TEXTURE_WRAP_S, gl.CLAMP_TO_EDGE);
      gl.texParameteri(gl.TEXTURE_2D, gl.TEXTURE_WRAP_T, gl.CLAMP_TO_EDGE);
      gl.texImage2D(
        gl.TEXTURE_2D,
        0,
        gl.RGBA,
        gl.RGBA,
        gl.UNSIGNED_BYTE,
        image,
      );
    }
    mesh(vertices, true);
  }
  return function draw(c: Brush, scene: Scene, flight: Flight) {
    const { view: v, active, pieces, cut } = scene;
    const head = project(flight.head);
    const pixels = Math.min(
      size,
      Math.max(96, Math.ceil(2 * half * c.getTransform().a)),
    );
    gl.viewport(0, 0, pixels, pixels);
    // Z is strictly increasing along the isometric viewing ray. Interpolate
    // it per fragment, including inside a single triangle crossing the deck.
    gl.uniformMatrix4fv(projection, false, [
      0.064 / half,
      -0.032 / half,
      0,
      0,
      -0.064 / half,
      -0.032 / half,
      0,
      0,
      0,
      rise / half,
      -1 / (2 * v.storey),
      0,
      -head.x / half,
      head.y / half,
      0.95,
      1,
    ]);
    gl.depthMask(true);
    gl.clear(gl.COLOR_BUFFER_BIT | gl.DEPTH_BUFFER_BIT);
    gl.colorMask(false, false, false, false);
    gl.uniform1f(roof, (active + (cut ? 2 : 1)) * v.storey);
    gl.uniform1f(phase, -2);
    gl.uniform4f(slice, 0, 0, 0, 0);
    const w = scene.window;
    if (w) gl.uniform4f(opening, w.x, w.y, w.z, rise / 0.064);
    else gl.uniform4f(opening, 0, 0, 0, 0);
    for (let level = 0; level <= active; level++) mesh(solids(v, level), false);
    if (scene.railings.length) mesh(new Float32Array(scene.railings), false);
    if (cut) {
      gl.uniform4f(slice, cut.x, cut.y, cut.z, rise / 0.064);
      mesh(solids(v, active + 1), false);
      gl.uniform4f(slice, 0, 0, 0, 0);
    }
    gl.uniform1f(phase, -1);
    for (const piece of pieces) cel(piece);
    gl.colorMask(true, true, true, true);
    gl.depthMask(false);
    gl.enable(gl.BLEND);
    const s = flight.cue.segment!;
    gl.uniform3f(from, s.from.x, s.from.y, s.from.z);
    gl.uniform3f(to, s.to.x, s.to.y, s.to.z);
    gl.uniform1f(time, flight.t);
    gl.uniform1f(age, flight.age);
    gl.uniform1f(seed, flight.seed);
    gl.uniform1f(
      phase,
      flight.phase === "flight" ? 0 : flight.phase === "hit" ? 1 : 2,
    );
    gl.uniform1f(
      strength,
      flight.phase === "flight" ? 1 : 1 - flight.age * flight.age,
    );
    mesh(ribbon(flight, v), true);
    if (flight.phase === "hit") {
      // Actual debit only. A billboard through the recorded contact, not
      // the current actor, and still behind all foreground geometry.
      const value = flight.cue.damage;
      if (lastDamage !== value) {
        pen.clearRect(0, 0, 128, 64);
        pen.font = "bold 44px Georgia, serif";
        pen.textAlign = "center";
        pen.strokeStyle = "#211526";
        pen.fillStyle = "#fff2ba";
        pen.lineWidth = 8;
        pen.strokeText(`−${value}`, 64, 47);
        pen.fillText(`−${value}`, 64, 47);
        const texture = textures.get(digits);
        if (texture) {
          gl.bindTexture(gl.TEXTURE_2D, texture);
          gl.texSubImage2D(
            gl.TEXTURE_2D,
            0,
            0,
            0,
            gl.RGBA,
            gl.UNSIGNED_BYTE,
            digits,
          );
        }
        lastDamage = value;
      }
      const vertices: number[] = [];
      for (const u of [0, 1])
        for (const y of [0, 1]) {
          const side = ((u - 0.5) * 64) / 0.128;
          vertices.push(
            side,
            -side,
            (49 + flight.age * 14 - y * 32) / rise,
            u,
            y,
          );
        }
      gl.uniform1f(phase, 3);
      cel({ image: digits, vertices: new Float32Array(vertices) });
    }
    c.drawImage(
      gl.canvas as HTMLCanvasElement,
      0,
      size - pixels,
      pixels,
      pixels,
      head.x - half,
      head.y - half,
      half * 2,
      half * 2,
    );
  };
}
