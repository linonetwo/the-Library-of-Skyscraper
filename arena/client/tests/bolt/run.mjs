// Opt-in, isolated renderer. No service, credentials, Vite or full client build.
import assert from "node:assert/strict";
import { mkdir } from "node:fs/promises";
import { resolve } from "node:path";
import { build } from "esbuild";
import { chromium } from "playwright";

const client = resolve(import.meta.dirname, "../..");
const out = process.argv[2];
if (out) await mkdir(out, { recursive: true });
const { outputFiles } = await build({
  entryPoints: [resolve(import.meta.dirname, "scene.mjs")],
  bundle: true,
  write: false,
  loader: { ".webp": "dataurl" },
});
const browser = await chromium.launch({
  args: ["--enable-unsafe-swiftshader"],
});
try {
  const page = await browser.newPage();
  const errors = [];
  page.on("pageerror", (error) => errors.push(error.message));
  await page.route("**/*", (route) => {
    const path = new URL(route.request().url()).pathname;
    if (path === "/")
      return route.fulfill({
        contentType: "text/html",
        body: `
      <style>body{margin:0;background:#091521}canvas{display:block}
      .gatherer{--figure:url(/hd/hero.png);--cape:url(/hd/overlay.png)}
      .guard{--figure:url(/hd/peer.png)}</style>
      <canvas><i class="sc-portrait gatherer"></i><i class="sc-portrait guard"></i></canvas>`,
      });
    if (path.startsWith("/assets/"))
      return route.fulfill({ path: client + "/public" + path });
    if (path.startsWith("/hd/"))
      return route.fulfill({
        path: client + "/../native/assets/hd2d/" + path.slice(4),
      });
    return route.abort();
  });
  await page.goto("http://hall.test/");
  await page.evaluate(() => {
    const get = HTMLCanvasElement.prototype.getContext;
    HTMLCanvasElement.prototype.getContext = function (type, opts) {
      const gl = get.call(this, type, opts);
      if (type === "webgl2" && opts?.depth) window.gl = gl;
      return gl;
    };
  });
  await page.addScriptTag({ content: outputFiles[0].text });
  for (const width of [1280, 390]) {
    await page.setViewportSize({ width, height: width === 390 ? 844 : 720 });
    const frame = async (name, ...args) => {
      const fallback = await page.evaluate(
        (args) => window.render(...args),
        args,
      );
      assert.equal(fallback, null);
      if (out)
        await page.screenshot({ path: resolve(out, `${width}-${name}.png`) });
    };
    await frame("bridge", 40);
    await frame("nock", 42, 0.25);
    await frame("flight", 44, 0.65);
    await frame("hit", 46, 0.22);
    await frame("impact", 45, 0.22, true);
    const follow = { camera: { following: "p1-guard" } };
    await frame("follow-hit", 46, 0.22, false, follow);
    await frame("follow-board", 45, 0.22, true, follow);
    const probe = async (name, ...args) => {
      const count = await page.evaluate((args) => window.probe(...args), args);
      if (out)
        await page.screenshot({ path: resolve(out, `${width}-${name}.png`) });
      console.log(width, name, count);
      return count;
    };
    const g3 = {
      storey: 4000,
      well: { x: [8000, 26000], y: [8000, 26000] },
      bridge: { x: [8000, 26000], y: [16000, 18000] },
    };
    const eye = { x: 16400, y: 15900, z: 4000 };
    const a = { x: 11000, y: 12000, z: 0 },
      b = { x: 12000, y: 10000, z: 0 };
    assert.equal(await probe("A-hidden", a, eye, g3), 0);
    assert.ok((await probe("B-open", b, eye, g3)) > 25);
    assert.ok((await probe("A-cut", a, { x: 11500, y: 11000, z: 0 }, g3)) > 25);
    // The very same authorized 4m flight along F0 disappears and reappears
    // behind the real 5m bridge. The camera never moves.
    const route = [
      { x: 13900, y: 9000, z: 0 },
      { x: 18000, y: 15000, z: 5000 },
      {},
    ];
    assert.ok((await probe("before", ...route, 0.17)) > 25);
    assert.equal(await probe("behind", ...route, 0.58), 0);
    assert.ok((await probe("after", ...route, 0.96)) > 25);
    const foot = { x: 15300, y: 15300, z: 0 };
    const shelf = {
      kind: "Archive",
      x: 17000,
      y: 17000,
      z: 0,
      cover: "solid",
      size: [2200, 2200, 3100],
    };
    assert.equal(await probe("shelf", foot, foot, { furniture: [shelf] }), 0);
    const under = { x: 1438, y: 11938, z: 0 };
    assert.equal(await probe("ramp", under, under), 0);
    const actor = {
      id: "near",
      x: 17200,
      y: 17200,
      z: 0,
      role: "guard",
      owner: "p1",
      hp: 100,
    };
    const behind = { x: 16500, y: 16500, z: 800 };
    const open = await probe("unmasked", behind, actor);
    const body = await probe("cutout", behind, actor, { actors: [actor] });
    assert.ok(
      body > 0 && body < open,
      `cel must only mask opaque pixels: ${body}/${open}`,
    );
    await frame("reduced", 44, 0.2, false, { reduced: true });
    assert.equal(await page.evaluate(() => window.gl.getError()), 0);
    const recovery = await page.evaluate(async () => {
      const gl = window.gl,
        ext = gl.getExtension("WEBGL_lose_context");
      const when = (type) =>
        new Promise((resolve, reject) => {
          const timer = setTimeout(() => reject(Error(type)), 8000);
          gl.canvas.addEventListener(
            type,
            () => {
              clearTimeout(timer);
              // Restoration is allowed only once contextlost dispatch has ended.
              setTimeout(resolve, 0);
            },
            { once: true },
          );
        });
      const lost = when("webglcontextlost");
      ext.loseContext();
      await lost;
      const fallback = await window.render(44, 0.5);
      const restored = when("webglcontextrestored");
      ext.restoreContext();
      await restored;
      return [fallback, await window.render(44, 0.6), gl.getError()];
    });
    assert.deepEqual(recovery, ["folio-bolt", null, 0]);
  }
  assert.deepEqual(errors, []);
} finally {
  await browser.close();
}
