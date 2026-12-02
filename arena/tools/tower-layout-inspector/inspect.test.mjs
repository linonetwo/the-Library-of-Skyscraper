import test from 'node:test';
import assert from 'node:assert/strict';
import {readFile} from 'node:fs/promises';
import {render} from './inspect.mjs';
import {generateLayout} from '../../shared/tower-map/packs/tower-short-v1/generate-layout.mjs';

test('real authoring proposal produces standalone escaped HTML', async () => {
 const recipe=JSON.parse(await readFile(new URL('../../shared/tower-map/packs/tower-short-v1/layout-recipe.json',import.meta.url)));
 const proposal=await generateLayout('0000000000000001',recipe);
 const html=render(proposal);
 assert.match(html,/通天塔布局检查器/);
 assert.match(html,/aria-label="楼层"/);
 assert.match(html,/Math\.max\(a\[0\],b\[0\]\)/);
 assert.doesNotMatch(html,/<script src=/);
 assert.throws(()=>render({}),/Invalid layout proposal/);
 proposal.rooms[0].id='</script><script>alert(1)</script>';
 assert.ok(!render(proposal).includes('</script><script>alert'));
});
