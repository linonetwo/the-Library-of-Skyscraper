import {test, expect} from '@playwright/test';
import {performTacticalAction, readTacticalState} from '../../tools/browser-tactical.mjs';

test('ordinary training starts compact, keyboard and MCP expose only explicit controls', async ({page}) => {
  const commands: string[] = [];
  page.on('request', request => {
    if (request.method() === 'POST' && request.url().endsWith('/commands')) commands.push(request.postData() ?? '');
  });
  await page.goto('/');
  await page.getByRole('button', {name: '开启训练远征', exact: true}).click();
  const region = page.getByRole('region', {name: '战术行动', exact: true});
  const toggle = region.getByRole('button', {name: '战术指挥', exact: true});
  await expect(toggle).toHaveAttribute('aria-expanded', 'false');
  await expect(region.getByLabel('战术目标', {exact: true})).toHaveCount(0);
  await toggle.focus();
  await page.keyboard.press('Enter');
  await expect(toggle).toHaveAttribute('aria-expanded', 'true');
  await expect(region.getByLabel('战术目标', {exact: true})).toBeVisible();
  const picking = region.getByRole('button', {name: '在地图选择目标', exact: true});
  await picking.click();
  await expect(region.getByRole('button', {name: '结束地图选取', exact: true})).toHaveAttribute('aria-pressed', 'true');
  await page.keyboard.press('Escape');
  await expect(toggle).toHaveAttribute('aria-expanded', 'false');
  await expect(toggle).toBeFocused();
  expect((await readTacticalState(page)).expanded).toBe(false);
  await performTacticalAction(page, {type: 'chooseTacticalAction', kind: 'attack'});
  expect((await readTacticalState(page)).expanded).toBe(true);
  await expect(picking).toHaveAttribute('aria-pressed', 'false');
  await performTacticalAction(page, {type: 'openTacticalDetails'});
  await expect(region.locator('details')).toHaveAttribute('open', '');
  await performTacticalAction(page, {type: 'closeTacticalControls'});
  await expect(toggle).toHaveAttribute('aria-expanded', 'false');
  expect(commands).toEqual([]);
});

test('tactical drill retains the existing open controls', async ({page}) => {
  await page.goto('/');
  await page.getByRole('button', {name: '开启战术演练', exact: true}).click();
  const region = page.getByRole('region', {name: '战术行动', exact: true});
  await expect(region.getByRole('button', {name: '战术指挥'})).toHaveAttribute('aria-expanded', 'true');
  await expect(region.getByLabel('战术目标', {exact: true})).toBeVisible();
});

test('native character dialog takes Escape and blocks tactical MCP until closed', async ({page}) => {
  const commands: string[] = [];
  page.on('request', request => {
    if (request.method() === 'POST' && request.url().endsWith('/commands')) commands.push(request.postData() ?? '');
  });
  await page.setViewportSize({width: 390, height: 844});
  await page.goto('/');
  await page.getByRole('button', {name: '开启训练远征', exact: true}).click();
  const region = page.getByRole('region', {name: '战术行动', exact: true});
  const toggle = region.getByRole('button', {name: '战术指挥', exact: true});
  await toggle.click();
  await expect(toggle).toHaveAttribute('aria-expanded', 'true');
  const trigger = page.getByRole('button', {name: '角色详情', exact: true});
  await trigger.click();
  const dialog = page.getByRole('dialog', {name: '角色详情', exact: true});
  await expect(dialog).toBeVisible();
  expect((await readTacticalState(page)).visible).toBe(false);
  await expect(performTacticalAction(page, {type: 'chooseTacticalAction', kind: 'attack'}))
    .rejects.toThrow('Tactical controls are not visible');
  await expect(performTacticalAction(page, {type: 'confirmTacticalAction'}))
    .rejects.toThrow('Tactical controls are not visible');
  expect(commands).toEqual([]);
  await page.keyboard.press('Escape');
  await expect(dialog).toHaveCount(0);
  await expect(trigger).toBeFocused();
  await expect(toggle).toHaveAttribute('aria-expanded', 'true');
  await page.keyboard.press('Escape');
  await expect(toggle).toHaveAttribute('aria-expanded', 'false');
  await expect(toggle).toBeFocused();
  expect(commands).toEqual([]);
});
