import assert from "node:assert/strict";
import { createRequire } from "node:module";
import test from "node:test";

// Opt in with ARENA_MOBILE_UI_URL pointing at a running client and its training server.
const url = process.env.ARENA_MOBILE_UI_URL;
test("mobile AI library searches official and saved modules without replacing the draft", { skip: !url }, async t => {
  const { chromium } = createRequire(new URL("../../e2e/package.json", import.meta.url))("playwright");
  const browser = await chromium.launch();
  t.after(() => browser.close());
  const page = await browser.newPage({ viewport: { width: 390, height: 844 }, isMobile: true, hasTouch: true });
  const panel = page.locator(".workspace-overlay");
  const button = name => panel.getByRole("button", { name, exact: true });
  const fits = async () => assert.equal(await panel.evaluate(el => el.scrollWidth - el.clientWidth), 0);
  await page.goto(new URL("?view=rules", url).href);
  await button("＋添加模块").waitFor();
  for (const width of [320, 390]) {
    await page.setViewportSize({ width, height: 844 });
    await fits();
    const tabs = panel.locator(".ai-mode-tabs");
    assert.equal(await tabs.evaluate(el => el.scrollWidth - el.clientWidth), 0);
  }

  await button("创建自定义模块").tap();
  await panel.getByLabel("自定义模块名称").fill("巡检测试");
  await panel.getByLabel("参数 1 显示名").fill("巡检货量");
  await button("保存到我的模块").tap();
  await panel.getByText(/已保存「巡检测试」/).waitFor();
  await button("调现有模块").tap();
  await button("＋添加模块").tap();
  const search = panel.getByRole("searchbox", { name: "搜索模块" });
  await search.fill("巡检货量");
  await panel.getByRole("button", { name: /^选择自定义模块 巡检测试 / }).waitFor();
  assert.equal(await panel.locator(".module-catalog-items article").count(), 0);
  await search.fill("没有这种模块");
  await panel.getByText(/无匹配模块/).waitFor();
  await button("清空").tap();
  assert.equal(await panel.locator(".module-catalog-items article").count(), 12);
  await search.fill(" 墨印 ");
  await fits();
  await button("选择模块 施放墨印").tap();
  await button("返回五卡").tap();
  assert.equal(await panel.locator(".behavior-card").count(), 5);
  await button("＋添加模块").tap();
  assert.equal(await search.inputValue(), "");
  await button("选择模块 施放墨印").tap();
  await button("确认转换并继续添加").tap();
  await panel.getByText("添加独立实例 · 施放墨印").waitFor();
  await fits();
  await page.getByRole("button", { name: "关闭面板" }).tap();
  await panel.waitFor({ state: "hidden" });
});
