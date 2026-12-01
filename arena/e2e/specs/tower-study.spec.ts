import {test,expect} from '@playwright/test';
test('public tower study uses GPU depth, real apertures and matching cutaway picking',async({page,request})=>{
 const api=await request.get('/api/studies/tower/well-m0');
 test.skip(api.status()===404,'Enable ARENA_TOWER_STUDY for the public fixture GPU study');
 expect(api.ok()).toBe(true);const dto=await api.json();expect(dto.viewScope).toBe('public-fixture');
 await page.goto('/tower-study');const canvas=page.locator('canvas');await expect(canvas).toHaveAttribute('data-study',/geometryHash/);
 const state=async()=>JSON.parse((await canvas.getAttribute('data-study'))!);
 const uncut=await state();expect(uncut.geometryHash).toBe(dto.geometryHash);expect(uncut.probes.find((p:any)=>p.id==='A')).toMatchObject({gpuFoot:'F1/bridge',gpuHead:'A',geometryFirst:'F1/bridge'});expect(uncut.probes.find((p:any)=>p.id==='B').geometryFirst).toBe('F0/slab');
 expect(JSON.parse((await canvas.getAttribute('data-gpu'))!).depthBits).toBeGreaterThan(0);
 const before=await canvas.screenshot();await page.getByRole('button',{name:'反转提交顺序',exact:true}).click();expect(await canvas.screenshot()).toEqual(before);
 await page.getByRole('button',{name:'仅剖 F1 桥',exact:true}).click();const cut=await state();expect(cut.cutSet).toEqual(['F1/bridge']);expect(cut.probes.find((p:any)=>p.id==='A').gpuFoot).toBe('F0/slab');expect(cut.probes.find((p:any)=>p.id==='B').geometryFirst).toBe('F0/slab');
 const after=await canvas.screenshot();expect(after).not.toEqual(before);await page.getByRole('button',{name:'反转提交顺序',exact:true}).click();expect(await canvas.screenshot()).toEqual(after);
 const a=cut.probes.find((p:any)=>p.id==='A');await canvas.click({position:a.canvas});await expect(page.locator('output')).toContainText('像素命中 F0/slab · 足点几何 F0/slab');
});
