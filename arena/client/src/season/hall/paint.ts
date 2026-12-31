import { columns, rails, section, stairs, walls } from "./architecture";
import { line, plane, type Art, type Brush } from "./art";
import { floor } from "./floor";
import { clamp, project, type Actor, type HallView, type Point } from "./model";
import { held, seals, type Ink } from "./ink/marks";
import { departure, turning } from "./blink/leaves";
import { castingNet } from "./net/rod";
import { nock } from "./bolt/rod";
import { sampleBolt, type Flight } from "./bolt/segments";
import { silhouettes, type Cut } from "./bolt/depth";
import { quillPass } from "./bolt/pass";
import { contactMark } from "./bolt/contact";
import { actor, furnishing } from "./sprites";
import { cover } from "./bookcase";
import { actorDepth, isCover, type Cover } from "./cover";
import type { Impact } from "./combat";
import { combatFrame } from "./effects";
import { drawLabels } from "./drawLabels";
import type { Box } from "./labels";
import { bodySizes, railLayer, type Silhouette } from "./framing";
import { footing } from "./footing";
import { turnPage } from "./pages/turn";
import type { Reading } from "./pages/shelf";

export type Camera = {
  focus: Point;
  window?: Cut;
  scale: number;
  player: string;
  following?: string;
  hits: Impact[];
  reduced?: boolean;
  hud?: Box[];
  now: number;
  ink?: Ink;
  reading?: Reading & { rack: Cover };
};

export function paint(c: Brush, art: Art, v: HallView, camera: Camera) {
  const { focus, scale, player, following, ink } = camera;
  const { width, height, clientWidth, clientHeight } = c.canvas;
  const eye = project(focus);
  const active = Math.floor(focus.z / v.storey);
  const sizes = bodySizes(v.actors, following);
  const contested = new Set(
    v.actors
      .filter((a) => a.hp > 0 && a.owner !== player)
      .map((a) => Math.floor(a.z / v.storey)),
  );
  const { reactions, cues, damage } = combatFrame(
    v.actors,
    camera.hits,
    camera.now,
    v.storey,
    sizes,
    camera.reduced ?? ink?.reduced ?? false,
  );
  function labels(actors: Actor[]) {
    drawLabels(c, actors, camera, sizes, damage, v.tick);
  }
  const progress = focus.z / v.storey - active;
  c.resetTransform();
  c.clearRect(0, 0, width, height);
  c.scale(width / clientWidth, height / clientHeight);
  c.translate(clientWidth / 2, clientHeight / 2);
  c.scale(scale, scale);
  c.translate(-eye.x, -eye.y);
  const flights: Flight[] = [];
  if (ink?.bolts)
    for (const cue of ink.bolts) {
      const flight = sampleBolt(cue, ink.time - 1, ink.reduced);
      if (flight) flights.push(flight);
    }
  const render = flights.length ? quillPass(c) : undefined;
  if (!flights.length && c.canvas.dataset.shaderFallback === "folio-bolt")
    delete c.canvas.dataset.shaderFallback;
  const bodies = render && silhouettes(c.getTransform());
  let cut: Cut | undefined;

  const stair = v.stairs[active];
  const climbing = progress > 0 && !!stair;
  const followed = following && v.actors.find((a) => a.id === following);
  const peel = followed
    ? v.actors
        .filter(
          (a) =>
            a.owner === followed.owner &&
            Math.abs(a.z - followed.z) < v.storey / 2,
        )
        .map(project)
    : [eye];
  function person(a: Actor) {
    const size = sizes.get(a.id) ?? 1;
    const foot = project(a);
    c.save();
    c.transform(size, 0, 0, size, foot.x * (1 - size), foot.y * (1 - size));
    const ground =
      ink &&
      (turning(ink, art, a) ?? castingNet(ink, art, a) ?? nock(ink, art, a));
    const cast = ground ?? (ink && held(ink, art, a, v, size));
    const flight =
      a.surface === "stair" && v.stairs[Math.floor(a.z / v.storey)];
    cast?.underneath(c);
    actor(
      c,
      art,
      a,
      a.owner === player,
      a.id === following,
      contested.has(Math.floor(a.z / v.storey)),
      flight
        ? footing(a.z, v.storey, flight.y[1] - flight.y[0], size)
        : undefined,
      ground
        ? (reactions.get(a.id) ?? ground.reaction)
        : (cast?.reaction ?? reactions.get(a.id)),
      bodies?.record,
    );
    cast?.above(c);
    c.restore();
  }
  function layer(c: Brush, level: number) {
    const z = level * v.storey;
    section(c, v, level);
    floor(c, art, v, level, ink);
    if (level >= active) walls(c, v, level);
    const up = v.stairs[level];
    if (up) stairs(c, art, up, z, v.storey);
    if (up && ink) seals(c, v, ink, level, true);
    // Without a depth context use a small, static shape in the real layer.
    // Later actors, cupboards and the next deck can still conceal it.
    if (!render)
      for (const f of flights) {
        if (Math.floor(f.head.z / v.storey) !== level) continue;
        const p = project(f.head);
        c.save();
        c.translate(p.x, p.y);
        const wing = f.phase === "break" ? 14 : 7;
        for (const side of [-1, 1])
          line(c, "#ffdf90", 2, 0, 6, side * wing, -4, 0, -16);
        c.restore();
      }
    const covers: Cover[] = [];
    const queue: {
      p: Point;
      run: () => void;
      height: number;
      depth?: number;
      opacity?: number;
    }[] = [];
    for (const f of v.furniture) {
      if (f.z !== z) continue;
      if (isCover(f)) {
        covers.push(f);
        queue.push({
          p: f,
          height: 0,
          run: () => {
            cover(c, art, f, v.actors);
            if (camera.reading?.rack === f)
              turnPage(c, f, camera.reading, camera.now);
          },
        });
      } else
        queue.push({
          p: f,
          run: () => furnishing(c, art, f, v.depth),
          height: 215,
        });
    }
    if (ink?.folds)
      for (const fold of ink.folds) {
        if (!fold.landing || fold.finish === "tail" || fold.origin.z !== z)
          continue;
        queue.push({
          p: fold.origin,
          depth: actorDepth(fold.origin, covers),
          height: 0,
          run: () => departure(c, art, ink, fold, sizes.get(fold.caster) ?? 1),
        });
      }
    const silhouettes: Silhouette[] = [];
    for (const a of v.actors) {
      if (Math.floor(a.z / v.storey) !== level) continue;
      const depth = actorDepth(a, covers);
      silhouettes.push({ ...project(a), depth, size: sizes.get(a.id) ?? 1 });
      if (!(level === active && climbing && a.surface === "stair"))
        queue.push({
          p: a,
          depth,
          run: () => person(a),
          height: 0,
        });
    }
    rails(
      v,
      level,
      (p, a, b, run) => {
        if (
          Math.abs(a.x - eye.x) > clientWidth / (2 * scale) + 96 ||
          Math.abs(a.y - eye.y) > clientHeight / (2 * scale) + 128
        )
          return;
        queue.push({
          p,
          run,
          height: 0,
          ...railLayer(a, b, p.x + p.y, silhouettes),
        });
      },
      c,
      bodies?.rail,
    );
    queue.sort(
      (a, b) => (a.depth ?? a.p.x + a.p.y) - (b.depth ?? b.p.x + b.p.y),
    );
    for (const item of queue) {
      const point = project(item.p);
      const dx = Math.abs(point.x - eye.x),
        dy = point.y - eye.y;
      if (
        dx > clientWidth / (2 * scale) + 210 ||
        Math.abs(dy) > clientHeight / (2 * scale) + 250
      )
        continue;
      c.globalAlpha = item.opacity ?? 1;
      if (level === active && item.height) {
        for (const foot of peel) {
          const x = Math.abs(point.x - foot.x),
            y = point.y - foot.y;
          if (x > 220 || y < -30 || y > item.height + 40) continue;
          c.globalAlpha = Math.min(
            c.globalAlpha,
            clamp(
              Math.max((x - 32) / 180, (y - item.height) / 40, -y / 30),
              0.42,
              1,
            ),
          );
        }
      }
      item.run();
      c.globalAlpha = 1;
    }
    for (const cue of cues)
      if (
        Math.floor(cue.target.z / v.storey) === level &&
        !(level === active && climbing && cue.target.surface === "stair")
      )
        cue.draw(c);
    if (contested.has(level) || damage.size)
      labels(
        v.actors.filter(
          (a) =>
            Math.floor(a.z / v.storey) === level &&
            !(level === active && climbing && a.surface === "stair") &&
            (contested.has(level) || damage.has(a.id)),
        ),
      );
  }
  for (let level = 0; level <= active; level++) {
    const aperture = level === active && camera.window;
    if (aperture) {
      c.save();
      const transform = c.getTransform();
      plane(c, aperture.z);
      c.beginPath();
      c.rect(-v.width, -v.depth, v.width + aperture.x, 3 * v.depth);
      c.rect(aperture.x, -v.depth, 2 * v.width, v.depth + aperture.y);
      c.clip();
      c.setTransform(transform);
    }
    layer(c, level);
    if (aperture) c.restore();
    if (level < active) {
      columns(c, v, level);
      c.save();
      c.resetTransform();
      c.fillStyle = camera.window ? "#0911213a" : "#09112198";
      c.fillRect(0, 0, width, height);
      c.restore();
    }
  }
  // Keep the landing end of the upper slab and progressively expose the
  // far gallery. Clip the whole layer (railings and props included) in
  // world space, never a translucent copy through the party. The overhead
  // bridge is absent entirely on the ground floor.
  if (climbing) {
    const z = (active + 1) * v.storey;
    const cutY = stair.y[1] + Math.max(0, 0.38 - progress) * v.depth;
    const cutX =
      stair.x[0] -
      Math.max(0, 0.6 - progress) * v.width +
      Math.max(0, progress - 0.74) ** 2 * 16 * v.width;
    cut = { x: cutX, y: cutY, z };
    c.save();
    const transform = c.getTransform();
    plane(c, z);
    c.beginPath();
    c.rect(-v.width, cutY, 3 * v.width, 2 * v.depth);
    c.rect(-v.width, -v.depth, v.width + cutX, v.depth + cutY);
    c.clip();
    c.setTransform(transform);
    c.save();
    c.resetTransform();
    c.fillStyle = "#09112198";
    c.fillRect(0, 0, width, height);
    c.restore();
    layer(c, active + 1);
    c.restore();
    if (cutX < stair.x[1] && cutY === stair.y[1]) {
      const a = project({ x: stair.x[1], y: cutY, z });
      const b = project({ x: v.width, y: cutY, z });
      line(c, "#c49561", 2, a.x, a.y, b.x, b.y);
    }
    const party = v.actors.filter(
      (a) => a.surface === "stair" && Math.floor(a.z / v.storey) === active,
    );
    party.sort((a, b) => a.x + a.y - b.x - b.y);
    for (const a of party) person(a);
    for (const cue of cues) if (party.includes(cue.target)) cue.draw(c);
    labels(party.filter((a) => contested.has(active) || damage.has(a.id)));
  }
  if (render && bodies)
    for (const f of flights)
      render(
        c,
        {
          view: v,
          active,
          window: camera.window,
          cut,
          pieces: bodies.pieces,
          railings: bodies.railings,
        },
        f,
      );
  for (const flight of flights) {
    if (
      flight.phase !== "flight" &&
      flight.cue.source === following &&
      flight.head.z < (active + 1) * v.storey
    )
      contactMark(c, flight, camera.hud);
  }
  c.resetTransform();
}
