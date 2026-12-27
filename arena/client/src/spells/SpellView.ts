import { Container, GlProgram, Mesh, MeshGeometry, Shader, UniformGroup } from 'pixi.js';
import type { Cue, Point } from './events';
import { foldPages, inkStamp, vertex } from './programs';

function piece(parent: Container, fragment: string) {
  const fx = new UniformGroup({ uAge: { value: 0, type: 'f32' }, uPhase: { value: 0, type: 'f32' } });
  const shader = new Shader({
    glProgram: GlProgram.from({ vertex, fragment, name: fragment === inkStamp ? 'inkStamp' : 'foldPages' }),
    resources: { fx },
  });
  const geometry = new MeshGeometry({
    positions: new Float32Array([-1,-1, 1,-1, 1,1, -1,1]),
    uvs: new Float32Array([0,0, 1,0, 1,1, 0,1]),
    indices: new Uint32Array([0,1,2, 0,2,3]),
  });
  const mesh = parent.addChild(new Mesh({ geometry, shader }));
  mesh.visible = false;
  return {
    hide() { mesh.visible = false; },
    show(p: Point, w: number, h: number, phase: number, age: number, rotation = 0) {
      mesh.visible = true;
      mesh.position.copyFrom(p);
      mesh.scale.set(w, h);
      mesh.rotation = rotation;
      fx.uniforms.uAge = age;
      fx.uniforms.uPhase = phase;
    },
    destroy() { mesh.destroy(); geometry.destroy(); shader.destroy(false); },
  };
}

/** One reusable cast slot. Both parents use the same projected coordinate space. */
export function spellView(ground: Container, front: Container) {
  const seal = piece(ground, inkStamp), brush = piece(front, inkStamp);
  const left = piece(ground, foldPages), right = piece(ground, foldPages);
  const pieces = [seal, brush, left, right];
  return {
    sample(cue: Cue | undefined, age: number, reduced = false) {
      for (const part of pieces) part.hide();
      if (!cue || !(age >= 0 && age < 1)) return;
      const t = reduced ? .38 : age;
      switch (cue.kind) {
        case 'charge': case 'break': {
          // The raised crystal sits close to the caster's face.
          const radius = cue.kind === 'charge' ? 29 : 46;
          brush.show(cue.tip, radius, radius, cue.kind === 'charge' ? 0 : 1, t);
          break;
        }
        case 'strike': {
          const { tip, impact } = cue;
          seal.show(impact, 163, 81.5, 3, t);
          if (!tip || reduced || age >= .42) break;
          const dx = impact.x-tip.x, dy = impact.y-tip.y;
          brush.show({ x: tip.x+dx/2, y: tip.y+dy/2 }, Math.hypot(dx,dy)/2, 58, 2, age, Math.atan2(dy,dx));
          break;
        }
        default:
          left.show({ ...cue.origin, y: cue.origin.y-105 }, 152, 156,
            cue.kind === 'fold' ? 0 : cue.kind === 'recoil' ? 1 : 2, t);
          if (cue.kind === 'blink') right.show({ ...cue.landing, y: cue.landing.y-105 }, 152, 156, 2, t);
      }
    },
    destroy() { for (const part of pieces) part.destroy(); },
  };
}
