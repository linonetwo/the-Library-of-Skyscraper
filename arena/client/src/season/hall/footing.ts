import { clamp, rise } from "./model.ts";

export const steps = (storey: number) => Math.ceil(storey / 200);

// draw the boots in the same projection as the treads. A horizontal screen
// offset du corresponds to (+du/0.128, -du/0.128) mm on the plan.
export function footing(z: number, storey: number, run: number, size: number) {
  const n = steps(storey);
  const step = storey / n;
  const height = z % storey;
  const gradient = storey / run;
  const blend = clamp(Math.min(height, storey - height) / step, 0, 1);
  return {
    tilt: (blend * rise * gradient) / 0.128,
    toe(x: number) {
      const pos = (height - (x * size * gradient) / 0.128) / step;
      // Centre the sole on its tread, easing across the lip during a stride.
      const edge = Math.round(pos);
      const t = clamp((pos - edge) / 0.48 + 0.5, 0, 1);
      const top = clamp(edge - 0.5 + t * t * (3 - 2 * t), 0, n);
      return (blend * (height - top * step) * rise) / size;
    },
  };
}
