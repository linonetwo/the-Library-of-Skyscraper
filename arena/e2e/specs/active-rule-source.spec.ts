import { test, expect } from "@playwright/test";
import { openMenu } from "./hud-helpers";

test("first AI view exposes published multi-file code and preserves the draft until confirmed", async ({ page }) => {
  test.setTimeout(90000);
  const errors: string[] = [];
  page.on("pageerror", error => errors.push(error.message));
  await page.goto("/");
  await page.getByRole("button", { name: "开启训练远征" }).click();
  await openMenu(page, "AI 模块编辑");
  const panel = page.getByRole("region", { name: "战场正在运行的代码" });
  await expect(panel).toContainText("没有已发布的 TypeScript");
  const seeded = await page.evaluate(async () => {
    const session = JSON.parse(sessionStorage.getItem("arena-session")!);
    const key = `arena-rule-project:${session.sessionId}:${session.playerId}`;
    const project = { entry: "main.ts", files: {
      "main.ts": "import { hold } from \"./hold\"; export function decide() { return hold(); }",
      "hold.ts": "export const hold = () => ({ intents: [] });",
    }};
    const response = await fetch(`/api/sessions/${session.sessionId}/scripts/publish`, {
      method: "POST", headers: { Authorization: `Bearer ${session.token}`, "Content-Type": "application/json" },
      body: JSON.stringify(project),
    });
    const result = await response.json();
    if (!response.ok || !result.compilation.bundle) throw new Error(JSON.stringify(result));
    return { project, hash: result.compilation.bundle.sourceHash, draft: localStorage.getItem(key) };
  });
  await expect(panel).toContainText(seeded.hash.slice(0, 12));
  await expect(panel.getByLabel("当前生效 TypeScript")).toHaveText(seeded.project.files["main.ts"]);
  await panel.getByLabel("生效源码文件").selectOption("hold.ts");
  await expect(panel.getByLabel("当前生效 TypeScript")).toHaveText(seeded.project.files["hold.ts"]);
  await panel.getByRole("button", { name: "编辑这份生效代码" }).click();
  await panel.getByRole("button", { name: "保留草稿" }).click();
  const readDraft = () => page.evaluate(() => {
    const s = JSON.parse(sessionStorage.getItem("arena-session")!);
    return localStorage.getItem(`arena-rule-project:${s.sessionId}:${s.playerId}`);
  });
  expect(await readDraft()).toBe(seeded.draft);
  await panel.getByRole("button", { name: "编辑这份生效代码" }).click();
  await panel.getByRole("button", { name: "确认替换本机草稿并编辑" }).click();
  await expect(page.getByRole("tab", { name: "TypeScript", exact: true })).toHaveAttribute("aria-selected", "true");
  await expect(page.getByRole("textbox", { name: "TypeScript规则源码" })).toBeVisible({ timeout: 30000 });
  expect(JSON.parse((await readDraft())!)).toMatchObject({ ...seeded.project, baseVersion: seeded.hash });
  await expect(panel).toContainText("发布后将替换本人整个小队");
  await page.getByRole("button", { name: "撤销上次替换", exact: true }).click();
  expect(await readDraft()).toBe(seeded.draft);
  await panel.getByRole("button", { name: "编辑这份生效代码" }).click();
  await panel.getByRole("button", { name: "确认替换本机草稿并编辑" }).click();
  const edited = `import type { RuleContext } from "@skyscraper/arena-script-sdk";
export function decide(ctx: RuleContext) {
  return { intents: ctx.squad.actors.filter(actor => actor.roomId === "room-0").map(actor => ({
    type: "move" as const, actorId: actor.id, roomId: "room-1", priority: 50
  })) };
}`;
  await page.context().grantPermissions(["clipboard-read", "clipboard-write"]);
  await page.evaluate(text => navigator.clipboard.writeText(text), edited);
  await page.getByRole("textbox", { name: "TypeScript规则源码" }).focus();
  await page.keyboard.press("ControlOrMeta+a");
  await page.keyboard.press("ControlOrMeta+v");
  await expect.poll(async () => JSON.parse((await readDraft())!).files["main.ts"]).toBe(edited);
  await expect(panel).toContainText(seeded.hash.slice(0, 12));
  const published = page.waitForResponse(response => response.url().endsWith("/scripts/publish"));
  await page.getByRole("button", { name: "发布到战场", exact: true }).click();
  const result = await (await published).json();
  expect(result.compilation.diagnostics).toEqual([]);
  expect(result.compilation.bundle.sourceHash).not.toBe(seeded.hash);
  await expect(panel).toContainText(result.compilation.bundle.sourceHash.slice(0, 12));
  const moved = await page.evaluate(async () => {
    const s = JSON.parse(sessionStorage.getItem("arena-session")!);
    return fetch(`/api/sessions/${s.sessionId}/commands`, {
      method: "POST", headers: { Authorization: `Bearer ${s.token}`, "Content-Type": "application/json" },
      body: JSON.stringify({ type: "step", ticks: 20 }),
    }).then(response => response.json());
  });
  expect(moved.actors.length).toBeGreaterThan(0);
  expect(moved.actors.every((actor: { roomId: string }) => actor.roomId === "room-1")).toBe(true);
  expect(errors).toEqual([]);
});
