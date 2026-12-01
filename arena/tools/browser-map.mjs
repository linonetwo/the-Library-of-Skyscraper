import { z } from 'zod';

export const mapActionSchemas = [
  z.object({ type: z.literal('panMap'), dx: z.number(), dy: z.number() }).strict(),
  z.object({ type: z.literal('overviewMap') }).strict(),
  z.object({ type: z.literal('selectRoom'), room: z.string().min(1).max(200) }).strict(),
  ...['moveToRoom', 'buildTower', 'buildCatalog'].map(type => z.object({ type: z.literal(type) }).strict()),
];

export function readMapState(page) {
  return page.locator('.pixi-map').evaluateAll(maps => maps.map(map => ({
    camera: JSON.parse(map.dataset.camera || 'null'),
    viewMode: map.closest('.camera-map')?.querySelector('.map-overview')?.dataset.mapMode || 'scene',
    viewport: { width: map.clientWidth, height: map.clientHeight },
    roomTargets: JSON.parse(map.dataset.roomTargets || '[]'),
  })));
}

export async function performMapAction(page, action) {
  const map = page.locator('.pixi-map').first();
  switch (action.type) {
    case 'overviewMap': await map.locator('..').locator('..').getByRole('button', { name: '战术图', exact: true }).click(); break;
    case 'panMap': {
      const box = await map.boundingBox();
      await page.mouse.move(box.x + box.width / 2, box.y + box.height / 2);
      await page.mouse.down();
      await page.mouse.move(box.x + box.width / 2 + action.dx, box.y + box.height / 2 + action.dy, { steps: 8 });
      await page.mouse.up();
      break;
    }
    case 'selectRoom': {
      const close = page.getByRole('button', { name: '关闭角色面板', exact: true });
      if (await close.isVisible()) await close.click();
      const camera = map.locator('..').locator('..');
      await camera.getByRole('button', { name: '战术图', exact: true }).click();
      // Match an exact published ID without interpolating it into a CSS selector.
      const nodes = camera.locator('.map-overview [data-room-id]');
      const known = await nodes.evaluateAll(elements => elements.map(element => element.dataset.roomId));
      const index = known.indexOf(action.room);
      if (index < 0) throw new Error(`Unknown room in the visible map: ${action.room}`);
      await nodes.nth(index).click();
      await camera.getByRole('button', { name: '进入此房间实景', exact: true }).click();
      await page.locator('.room-popup').filter({ hasText: action.room }).waitFor();
      break;
    }
    case 'moveToRoom': await page.getByRole('button', { name: '派遣选中角色', exact: true }).click(); break;
    case 'buildTower': await page.getByRole('button', { name: '建造哨塔', exact: true }).click(); break;
    case 'buildCatalog': await page.getByRole('button', { name: '建造编目台', exact: true }).click(); break;
    default: return false;
  }
  return true;
}
