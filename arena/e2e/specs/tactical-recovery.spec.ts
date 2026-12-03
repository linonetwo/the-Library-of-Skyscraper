import { test, expect, type Locator } from '@playwright/test';
import { performMapAction } from '../../tools/browser-map.mjs';
import { openMenu } from './hud-helpers';
import { actor, at, bar, enabled, errors, evidence, move, state, training, until } from './tactical-helpers';

test('paid heavy interruption, living recovery and continuous recorded poses', async ({ page }, info) => {
  test.skip(!enabled, 'Set ARENA_V070_ACCEPTANCE=1 against an isolated fixed-package service.');
  test.setTimeout(90000);
  const pageErrors = errors(page);
  const guardId = 'p1-guard';
  const tactics = (s: any) => s.tactics.actorStates.find((a: any) => a.actorId === guardId);
  const castEvent = (s: any, phase: string) => s.events.findLast((e: any) =>
    e.tactical?.actorId === guardId && e.tactical.action === 'cast' && e.tactical.phase === phase);
  const command = async (button: Locator, type: string) => {
    await expect(button).toBeEnabled();
    const receipt = page.waitForResponse(r => r.url().endsWith('/commands') &&
      r.request().method() === 'POST' && r.request().postDataJSON()?.type === type);
    await button.click();
    const response = await receipt;
    expect(response.status()).toBe(200);
    return response.json();
  };

  await training(page);
  await page.getByRole('button', { name: '选择守卷人', exact: true }).click();
  await page.getByLabel('撤退阈值', { exact: true }).selectOption('0');
  await move(page, 'room-3');
  await openMenu(page, '训练控制');
  // Preparation uses the real paused training controls, not an all-natural-clock claim.
  const actionable = (s: any) => at(s, guardId, 'room-3') && actor(s, guardId).hp > 0 &&
    !tactics(s).cast && !tactics(s).recovery && tactics(s).energy >= 1 && tactics(s).castReadyTick <= s.tick &&
    s.events.some((e: any) => e.tick === s.tick && e.tactical?.action === 'heavy' &&
      e.tactical.phase === 'telegraph' && e.tactical.targetId === guardId);
  let warned = await state(page);
  while (warned.tick < 55 && !actionable(warned)) {
    const previous = warned.tick;
    warned = await command(page.getByRole('button', { name: '单步', exact: true }), 'step');
    expect(warned.tick).toBe(previous + 1);
  }
  expect(actionable(warned), 'The actual recorded heavy warning must be actionable').toBe(true);
  await bar(page).getByLabel('战术行动', { exact: true }).selectOption('cast');
  await bar(page).getByLabel('战术目标', { exact: true }).selectOption('drill-guardian-b');
  const paid = await command(bar(page).getByRole('button', { name: '确认定向墨印', exact: true }), 'cast');
  const started = castEvent(paid, 'started');
  expect(started).toBeTruthy();
  expect(started.tick).toBe(warned.tick);
  expect(started.tactical.values.energyBefore - started.tactical.values.energyAfter).toBe(1);

  // From the paid cast onward, the unmodified 500ms authority clock runs through recovery.
  await command(page.getByRole('button', { name: '继续', exact: true }), 'pause');
  const interruptedWorld = await until(page, s => castEvent(s, 'interrupted')?.tick >= started.tick, 6000);
  const interrupted = castEvent(interruptedWorld, 'interrupted');
  expect(interrupted.tactical.reasonCode).toBe('heavy-hit');
  expect(tactics(interruptedWorld).energy).toBe(started.tactical.values.energyAfter);
  const recovery = tactics(interruptedWorld).recovery;
  expect(recovery).toBeTruthy();
  expect(recovery.risingTick).toBe(recovery.startedTick + 2);
  expect(recovery.endsTick).toBe(recovery.startedTick + 4);
  const risen = await until(page, s => s.tick >= recovery.endsTick && !tactics(s).recovery && actor(s, guardId).hp > 0, 6000);
  await command(page.locator('.simulation-bar').getByRole('button', { name: '暂停', exact: true }), 'pause');
  // Avoid the fixed package's training-bar/room-popup overlap; no forced clicks.
  await page.getByRole('button', { name: '收起训练控制', exact: true }).click();
  await performMapAction(page, { type: 'selectRoom', room: 'room-0' });
  const departed = await command(page.getByRole('button', { name: '派遣选中角色', exact: true }), 'move');
  expect(actor(departed, guardId).travel?.targetRoomId).toBe('room-0');
  await page.getByRole('button', { name: '关闭房间详情', exact: true }).click();
  // Departure, unlike another attack, does not confuse normal attack-cooldown with recovery.
  await evidence(page, info, 'recovered-departure', { started, interrupted, recovery, risenTick: risen.tick, actor: actor(departed, guardId) });

  const timeline = await page.evaluate(async () => {
    const auth = JSON.parse(sessionStorage.getItem('arena-session')!);
    const response = await fetch(`/api/sessions/${auth.sessionId}/replay/timeline`, {
      headers: { Authorization: `Bearer ${auth.token}` },
    });
    if (!response.ok) throw new Error(`Timeline read ${response.status}`);
    return response.json();
  });
  const interval = timeline.frames.filter((f: any) => f.tick >= started.tick && f.tick <= recovery.endsTick);
  expect(interval.some((f: any) => castEvent(f.snapshot, 'released')?.tick >= started.tick)).toBe(false);
  const first = timeline.frames.findIndex((f: any) => f.tick === started.tick && tactics(f.snapshot).cast);
  const rising = timeline.frames.findIndex((f: any) => f.tick === recovery.risingTick && tactics(f.snapshot).recovery?.phase === 'rising');
  const last = timeline.frames.findIndex((f: any) => f.tick >= recovery.endsTick);
  expect(first).toBeGreaterThanOrEqual(0);
  expect(rising).toBeGreaterThan(first);
  expect(last).toBeGreaterThan(rising);
  const replayCommands: unknown[] = [];
  page.on('request', r => { if (r.url().endsWith('/commands')) replayCommands.push(r.postDataJSON()); });
  await openMenu(page, '赛局日志');
  await page.getByRole('button', { name: '播放赛局回放', exact: true }).click();
  const dialog = page.getByRole('dialog', { name: '书苑行迹 · 赛局回放', exact: true });
  const range = dialog.getByRole('slider', { name: '回放进度', exact: true });
  const map = dialog.locator('.pixi-map');
  const pose = () => map.evaluate((el, id) => ({
    authority: JSON.parse(el.dataset.authorityState!),
    actor: JSON.parse(el.dataset.actors!).find((a: any) => a.id === id),
  }), guardId);
  await range.fill(String(rising));
  await expect.poll(async () => (await pose()).actor.animation).toBe('recover');
  const frozen = await pose();
  await page.waitForTimeout(1200);
  expect(await pose()).toEqual(frozen);
  await range.fill(String(first));
  await expect.poll(async () => (await pose()).actor.animation).toBe('cast');
  await map.getByRole('button', { name: '全图总览', exact: true }).click();
  const position = await map.evaluate((el, id) => {
    const a = JSON.parse(el.dataset.actors!).find((a: any) => a.id === id);
    const c = JSON.parse(el.dataset.camera!);
    return { x: c.x + a.x * c.scale, y: c.y + a.y * c.scale };
  }, guardId);
  await map.locator('canvas').click({ position });
  await dialog.getByRole('button', { name: '播放回放', exact: true }).click();
  const observed: any[] = [];
  const captured = new Set<string>();
  await expect.poll(async () => {
    const frame = await pose();
    const index = Number(await range.inputValue());
    observed.push({ index, operationIndex: timeline.frames[index].operationIndex, ...frame });
    if (!captured.has(frame.actor.animation)) {
      captured.add(frame.actor.animation);
      // Playback continues while the screenshot is encoded; its visible HUD is the capture tick.
      await dialog.screenshot({ path: info.outputPath(`playing-${frame.actor.animation}.png`) });
    }
    return index >= last;
  }, { timeout: 15000, intervals: [45] }).toBe(true);
  for (const animation of ['cast', 'down', 'recover']) expect(captured.has(animation), `Actually played ${animation}`).toBe(true);
  const downTick = observed.find(f => f.actor.animation === 'down').authority.tick;
  const risingTick = observed.find(f => f.actor.animation === 'recover').authority.tick;
  expect(downTick).toBeGreaterThanOrEqual(recovery.startedTick);
  expect(downTick).toBeLessThan(recovery.risingTick);
  expect(risingTick).toBeGreaterThanOrEqual(recovery.risingTick);
  expect(risingTick).toBeLessThan(recovery.endsTick);
  expect(replayCommands).toEqual([]);
  expect((await state(page)).tick).toBe(departed.tick);
  await info.attach('heavy-recovery', { body: JSON.stringify({
    scope: 'Paused preparation; natural clock interruption/recovery; actual continuous replay. Not lethal ordering, all-natural preparation or full direction/art approval.',
    started, interrupted, recovery, frozen, observed,
  }, null, 2), contentType: 'application/json' });
  expect(pageErrors).toEqual([]);
});
