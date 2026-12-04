import { z } from 'zod';

const panel = page => page.getByRole('region', { name: '战场正在运行的代码', exact: true });
const buttons = {
  requestActiveSourceEdit: '编辑这份生效代码',
  confirmActiveSourceEdit: '确认替换本机草稿并编辑',
  keepActiveSourceDraft: '保留草稿',
};

export const activeSourceActionSchemas = [
  z.object({ type: z.literal('selectActiveSourceFile'), file: z.string().min(1) }).strict(),
  ...Object.keys(buttons).map(type => z.object({ type: z.literal(type) }).strict()),
];

export async function performActiveSourceAction(page, action) {
  const region = panel(page);
  if (action.type === 'selectActiveSourceFile') {
    await region.getByLabel('生效源码文件', { exact: true }).selectOption(action.file);
  } else if (Object.hasOwn(buttons, action.type)) {
    await region.getByRole('button', { name: buttons[action.type], exact: true }).click();
    if (action.type === 'confirmActiveSourceEdit') {
      await page.getByRole('textbox', { name: 'TypeScript规则源码' }).waitFor({ timeout: 20000 });
    }
  } else return false;
  return true;
}

export async function readActiveSourceState(page) {
  const region = panel(page);
  if (!await region.isVisible()) return null;
  const state = await region.evaluate(element => {
    const files = element.querySelector('select');
    return {
      hashPrefix: element.querySelector('p code')?.textContent ?? null,
      files: [...(files?.options ?? [])].map(option => option.value),
      selectedFile: files?.value ?? null,
      source: element.querySelector('pre')?.textContent ?? null,
      status: element.querySelector('[role="alert"], [role="status"]')?.textContent ?? null,
    };
  });
  const [draft] = await page.getByRole('tablist', { name: '规则源码文件', exact: true })
    .getByRole('tab', { selected: true }).allTextContents();
  return {
    ...state,
    awaitingConfirmation: await region.getByRole('button', { name: buttons.keepActiveSourceDraft, exact: true }).isVisible(),
    draftFile: draft?.replace(/ · 入口$/, '') ?? null,
  };
}
