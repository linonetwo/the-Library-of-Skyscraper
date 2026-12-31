import { Container, GlProgram, Mesh, MeshGeometry, Shader, UniformGroup } from "pixi.js";
import { inkStamp, vertex } from "./programs";
import type { Point } from "./events";
import { intersects, type InkSample, type Viewport } from "./liveInk";

const fragment = "#define INK_FLOOR\n" + inkStamp;

function makePiece(geometry: MeshGeometry) {
  const fx = new UniformGroup({
    uAge: { value: 0, type: "f32" },
    uPhase: { value: 0, type: "f32" },
    uRoom: { value: new Float32Array(3), type: "vec3<f32>" },
  });
  const shader = new Shader({
    glProgram: GlProgram.from({ vertex, fragment, name: "liveInkStamp" }),
    resources: { fx },
  });
  const mesh = new Mesh({ geometry, shader });
  mesh.eventMode = "none";
  return { mesh, shader, uniforms: fx.uniforms };
}

/** World-local Pixi meshes. Slots are resampled from scratch, not attached to
 * a wall-clock tween. One geometry, independent uniforms, at most 64 meshes. */
export class InkLayer {
  private readonly geometry = new MeshGeometry({
    positions: new Float32Array([-1,-1, 1,-1, 1,1, -1,1]),
    uvs: new Float32Array([0,0, 1,0, 1,1, 0,1]),
    indices: new Uint32Array([0,1,2, 0,2,3]),
  });
  private readonly pool: ReturnType<typeof makePiece>[] = [];
  private used = 0;
  private readonly reduced = window.matchMedia("(prefers-reduced-motion: reduce)");

  constructor(private ground: Container, private entities: Container) {}

  private draw(view: Viewport, sample: InkSample, phase: number, at: Point,
    w: number, h: number, rotation = 0) {
    if (this.used >= 64 || !intersects(view, at, w, h, rotation)) return;
    const slot = this.pool[this.used] ??= makePiece(this.geometry);
    this.used++;
    const { mesh, uniforms } = slot;
    const layer = phase === 3 ? this.ground : this.entities;
    if (mesh.parent !== layer) layer.addChild(mesh);
    mesh.zIndex = phase === 3 ? 0 : sample.depth + 0.01;
    mesh.visible = true;
    mesh.position.copyFrom(at);
    mesh.scale.set(w, h);
    mesh.rotation = rotation;
    uniforms.uAge = this.reduced.matches ? 0.38 : sample.age;
    uniforms.uPhase = phase;
    if (sample.kind === "strike") {
      const { point, floor } = sample;
      uniforms.uRoom[0] = point.x - floor.center.x;
      uniforms.uRoom[1] = point.y - floor.center.y;
      uniforms.uRoom[2] = floor.half;
    }
    return true;
  }

  sample(samples: InkSample[], view: Viewport) {
    this.used = 0;
    const hits = [];
    for (const s of samples) {
      if (s.kind === "strike" && this.draw(view, s, 3, s.impact, 128, 64)) hits.push(s);
    }
    for (const s of samples) {
      if (s.kind === "charge") this.draw(view, s, 0, s.tip, 38, 38);
      if (s.kind === "break") this.draw(view, s, 1, s.tip, 64, 64);
      if (s.kind !== "strike" || !s.tip || this.reduced.matches || s.age >= 0.42) continue;
      const dx = s.impact.x - s.tip.x, dy = s.impact.y - s.tip.y;
      this.draw(view, s, 2, { x: s.tip.x + dx / 2, y: s.tip.y + dy / 2 },
        Math.hypot(dx, dy) / 2, 32, Math.atan2(dy, dx));
    }
    for (let i = this.used; i < this.pool.length; i++) this.pool[i].mesh.visible = false;
    return hits;
  }

  destroy() {
    for (const { mesh, shader } of this.pool) {
      mesh.destroy();
      shader.destroy(false);
    }
    this.pool.length = 0;
    this.geometry.destroy(true);
  }
}
