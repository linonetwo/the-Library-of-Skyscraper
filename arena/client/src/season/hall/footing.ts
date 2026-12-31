import { clamp, rise } from "./model.ts";

export const steps = (storey: number) => Math.ceil(storey / 200);

// Draw the boots in the same projection as the treads. A horizontal screen
// offset du corresponds to (+du/0.128, -du/0.128) mm on the plan.
export function footing(z: number, storey: number, run: number, size: number) {
  const n = steps(storey);
  const step = storey / n;
  const height = z % storey;
  const gradient = storey / run;
  const blend = clamp(Math.min(height, storey - height) / step, 0, 1);
  const position = (x: number) => (height - (x * size * gradient) / 0.128) / step;
  return {
    tilt: (blend * rise * gradient) / 0.128,
    // Flatten the projected +X edge before clipping. Only the short
    // contact shadow is confined to one tread; the stance stays on the ramp.
    contact(x: number) {
      const pos = position(x);
      const depth = (run * 0.064) / (n * size);
      return { start: (Math.floor(pos) - pos) * depth, depth };
    },
    toe(x: number) {
      const pos = position(x);
      // Centre the sole on its tread, easing across the lip during a stride.
      const edge = Math.round(pos);
      const t = clamp((pos - edge) / 0.48 + 0.5, 0, 1);
      const top = clamp(edge - 0.5 + t * t * (3 - 2 * t), 0, n);
      return (blend * (height - top * step) * rise) / size;
    },
  };
}
