import { loadArt } from "../../src/season/hall/art";
import { loadStaff } from "../../src/season/hall/ink/staff";
import { advance, sample } from "../../src/season/hall/motion";
import { paint } from "../../src/season/hall/paint";
import { hall, cue, segment } from "./fixture.mjs";

const canvas = document.querySelector("canvas");
const c = canvas.getContext("2d", { willReadFrequently: true });
const assets = Promise.all([loadArt(canvas), loadStaff()]);
window.render = async function (
  tick,
  fraction = 0,
  blocked = false,
  options = {},
) {
  const [art, staff] = await assets;
  canvas.width = innerWidth;
  canvas.height = innerHeight;
  const v = { ...hall(tick, blocked), ...options.view };
  const start = advance(hall(tick - 2, blocked), undefined, -1000, 1000, "p1");
  const before = advance(hall(tick - 1, blocked), start, 0, 1000, "p1");
  const track = advance(v, before, 1000, 1000, "p1");
  const now = 1000 + fraction * 1000;
  const ink = {
    staff,
    casts: track.casts,
    folds: track.folds,
    weave: track.weave,
    bolts: track.bolts,
    time: tick + fraction,
    reduced: !!options.reduced,
  };
  paint(
    c,
    art,
    { ...v, actors: sample(track, now) },
    {
      focus: { x: 18800, y: 16300, z: 5000 },
      scale: innerWidth <= 390 ? 0.88 : 1,
      player: "p1",
      now,
      hits: track.hits,
      ink,
      ...options.camera,
    },
  );
  return canvas.dataset.shaderFallback ?? null;
};

// Compare the actual RGBA outputs of the hall, not a DOM flag or a projection
// predicate. Place a recorded contact on the diagnostic patch in each case.
window.probe = async function (point, focus, extra = {}, travel) {
  const from = { ...point, z: point.z + 1600 };
  const cast =
    travel != null
      ? cue(2, "flight", {
          origin: point,
          originSurface: "floor:0",
          muzzle: from,
          segment: segment(from, { ...from, y: from.y + 4000 }),
        })
      : cue(2, "miss", {
          muzzle: from,
          segment: segment(from, point),
          reason: "cover",
          impact: point,
        });
  const draw = async (casts) => {
    await window.render(travel != null ? 44 : 45, travel ?? 0.25, false, {
      camera: { focus, scale: 1 },
      view: { actors: [], ...extra, casts },
    });
    return c.getImageData(0, 0, canvas.width, canvas.height).data;
  };
  const base = await draw([]),
    sampled = await draw([cast]);
  let changed = 0;
  for (let i = 0; i < base.length; i += 4) {
    if (
      Math.abs(sampled[i] - base[i]) +
        Math.abs(sampled[i + 1] - base[i + 1]) +
        Math.abs(sampled[i + 2] - base[i + 2]) >
      24
    )
      changed++;
  }
  return changed;
};
