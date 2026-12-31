import {
  registeredAnchorPoint,
  type DollFrameAnchors,
} from "../../../registeredAnchors";
import type { Brush } from "../art";

const root = "/assets/iso-v070-combat-study/cast/";
const compass = ["E", "SE", "S", "SW", "W", "NW", "N", "NE"] as const;
type XY = { x: number; y: number };
type Frame = { frame: XY & { w: number; h: number }; spriteSourceSize: XY };
type Descriptor = {
  anchorsByDirection: Record<string, DollFrameAnchors[]>;
  layerOrderByDirection: Record<string, string[]>;
  renderScale: number;
};

async function json<T>(name: string): Promise<T> {
  const r = await fetch(root + name + ".json");
  if (!r.ok) throw Error(name);
  return r.json();
}

async function layer(name: string) {
  const stem = `cast-${name}-0`;
  const sheet = new Image();
  sheet.src = root + stem + ".png";
  const [atlas] = await Promise.all([
    json<{ frames: Record<string, Frame> }>(stem),
    sheet.decode(),
  ]);
  return (c: Brush, key: string, origin: XY, scale: number) => {
    const { frame: f, spriteSourceSize: s } =
      atlas.frames[`cast/${name}/${key}`];
    c.drawImage(
      sheet,
      f.x,
      f.y,
      f.w,
      f.h,
      origin.x + s.x * scale,
      origin.y + s.y * scale,
      f.w * scale,
      f.h * scale,
    );
  };
}

async function load() {
  const [desc, front, back, hand] = await Promise.all([
    json<Descriptor>("atlas-budget"),
    layer("weapon-staff-front"),
    layer("weapon-staff-back"),
    layer("hand-grip"),
  ]);
  // Retarget the original hand/weapon pose to the HD guard's free palm.
  // Both the trimmed pixels and the nib use the *same* untrimmed anchor.
  return (palm: XY, frame: number, dx: number, dy: number) => {
    const dir =
      compass[(Math.round((Math.atan2(2 * dy, dx) * 4) / Math.PI) + 8) % 8];
    const { grip, staffTip } = desc.anchorsByDirection[dir][frame];
    const scale = desc.renderScale;
    const origin = registeredAnchorPoint(palm, [0, 0], grip, scale);
    const tip = registeredAnchorPoint(palm, staffTip, grip, scale);
    const key = `${dir}/${String(frame).padStart(2, "0")}`;
    const rear = desc.layerOrderByDirection[dir].includes("weapon-staff-back");
    return {
      tip,
      underneath(c: Brush) {
        if (rear) back(c, key, origin, scale);
      },
      above(c: Brush) {
        if (!rear) front(c, key, origin, scale);
        hand(c, key, origin, scale);
      },
    };
  };
}

export type Staff = Awaited<ReturnType<typeof load>>;
let shared: Promise<Staff> | undefined;
export function loadStaff() {
  return (shared ??= load().catch((error) => {
    shared = undefined;
    throw error;
  }));
}
