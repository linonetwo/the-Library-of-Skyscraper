type Box = { x: number; y: number; width: number; height: number };
type Label = Box & { visible: boolean };

// Boxes use centre coordinates in the shared entity layer. Text positions
// remain local to their parent; always start from the original anchor.
export class WorldLabels {
  private occupied: Box[] = [];
  readonly detailed: boolean;
  readonly scale: number;
  constructor(scale: number) {
    this.scale = scale;
    this.detailed = scale >= 0.8;
  }

  reserve(box: Box) {
    this.occupied.push(box);
  }

  place(label: Label, x: number, y: number, offsets: number[], parentY = 0) {
    label.visible = false;
    const { width, height } = label;
    const gap = 4 / this.scale;
    for (const offset of offsets) {
      const cy = y + offset;
      if (this.occupied.some(b =>
        Math.abs(x - b.x) < (width + b.width) / 2 + gap &&
        Math.abs(cy - b.y) < (height + b.height) / 2 + gap
      )) continue;
      this.reserve({ x, y: cy, width, height });
      label.y = cy - parentY;
      label.visible = true;
      return;
    }
  }
}
