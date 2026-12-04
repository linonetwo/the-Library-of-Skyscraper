import { test, expect } from '@playwright/test';

test('390px character dialog isolates commands and Escape restores them', async ({ page }) => {
  const errors: string[] = [];
  page.on('pageerror', error => errors.push(error.message));
  await page.setViewportSize({ width: 390, height: 844 });
  await page.goto('/');
  await page.getByRole('button', { name: '开启训练远征', exact: true }).click();
  await expect(page.locator('.pixi-map').first()).toHaveAttribute('aria-busy', 'false', { timeout: 30000 });
  await page.getByRole('button', { name: '收起任务', exact: true }).click();
  const trigger = page.getByRole('button', { name: '角色详情', exact: true });
  const tasks = await page.locator('.game-dock').innerText();
  await trigger.click();
  const dialog = page.getByRole('dialog', { name: '角色详情', exact: true });
  await expect(dialog).toBeVisible();
  await expect(page.locator('.game-hud')).toBeHidden();
  await expect(page.locator('.battlefield-background')).toHaveAttribute('inert', '');
  await expect(page.getByRole('button', { name: '关闭角色面板' })).toBeFocused();
  const portrait = dialog.locator('img[alt="同相机角色预览"]');
  await expect.poll(() => portrait.evaluate((img: HTMLImageElement) => img.complete && img.naturalWidth > 0)).toBe(true);
  const bounds = await dialog.boundingBox();
  expect(bounds!.x).toBeGreaterThanOrEqual(0);
  expect(bounds!.x + bounds!.width).toBeLessThanOrEqual(390);
  expect(bounds!.y + bounds!.height).toBeLessThanOrEqual(844);
  for (let i = 0; i < 40; i++) {
    await page.keyboard.press('Tab');
    expect(await dialog.evaluate(element => element.contains(document.activeElement))).toBe(true);
  }
  await page.keyboard.press('Escape');
  await expect(dialog).toHaveCount(0);
  await expect(trigger).toBeFocused();
  await expect(page.locator('.game-hud')).toBeVisible();
  await expect.poll(() => page.locator('.game-dock').innerText()).toBe(tasks);
  await expect(page.getByRole('button', { name: '安排任务', exact: true })).toBeVisible();
  await expect(page.locator('.battlefield-background')).not.toHaveAttribute('inert');
  await trigger.click();
  await page.getByRole('button', { name: '关闭角色面板' }).click();
  await expect(trigger).toBeFocused();
  expect(errors).toEqual([]);
});
