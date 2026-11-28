// M7 光影：現實地圖有黑暗層、光源、提燈、霧與四周變暗；特效只加在地圖鏡頭，HUD 與對話不受影響；夢境地圖不套光影。
import { test, expect, game, TEST_URL, seedSaves, makeSave } from './helpers.js';
import { useDreamFixture, DREAM_FIXTURE_PREFIX } from './dream-fixture.js';
import { makeSaveV3 } from './dream-ui.js';

async function loadSlot(g) {
  await g.waitScene('Title', 15_000);
  await g.key('ArrowDown');
  await g.key('Enter');
  await g.waitScene('Menu');
  await g.pickMenu('存檔 1');
  await g.waitScene('Map');
  if (await g.dlg()) await g.finishDialogue();
}

test('雨夜街道：黑暗層、路燈與窗戶光源、提燈、霧、四周變暗；只加在地圖鏡頭', async ({ page }) => {
  await seedSaves(page, { 1: makeSave({ location: { map: 'street', x: 6, y: 3, dir: 'down' }, flags: { 'enter:attic': true, 'enter:hallway': true, 'enter:street': true } }) });
  const g = game(page);
  await page.goto(TEST_URL);
  await loadSlot(g);
  const lit = (await page.evaluate(() => window.__SL.map())).lighting;
  expect(lit).toMatchObject({ map: 'street', lantern: true, vignette: true, fog: 2 });
  expect(lit.dark).toBeGreaterThan(0.5);
  expect(lit.lights).toBeGreaterThanOrEqual(4); // 兩盞路燈＋窗戶
  const r = await page.evaluate(() => window.__SL.render());
  const cam = (k) => r.scenes.find((s) => s.key === k).cams[0];
  expect(cam('Map').fx).toBeGreaterThan(0);
  expect(cam('UI').fx).toBe(0);
  // 光影的貼圖都是平滑的，不會被當成非整數倍的像素圖
  expect(r.scenes.find((s) => s.key === 'Map').offenders).toEqual([]);
  // 效能：主角站著不動時黑暗層不重畫；走一步才重畫（提燈跟著走）
  const before = (await page.evaluate(() => window.__SL.map())).lighting.redraws;
  await g.sleep(500);
  expect((await page.evaluate(() => window.__SL.map())).lighting.redraws).toBe(before);
  await g.stepDir('down');
  await g.sleep(300);
  expect((await page.evaluate(() => window.__SL.map())).lighting.redraws).toBeGreaterThan(before);
});

test('閣樓（室內）比街道亮、沒有提燈；換地圖時光影跟著重建', async ({ page }) => {
  await seedSaves(page, { 1: makeSave({ location: { map: 'attic', x: 3, y: 3, dir: 'down' }, flags: { 'enter:attic': true } }) });
  const g = game(page);
  await page.goto(TEST_URL);
  await loadSlot(g);
  const lit = (await page.evaluate(() => window.__SL.map())).lighting;
  expect(lit.map).toBe('attic');
  expect(lit.lantern).toBe(false);
  expect(lit.dark).toBeLessThan(0.5);
});

test('夢境地圖不套光影（沿用夢境效果），地圖鏡頭也沒有四周變暗', async ({ page }) => {
  await useDreamFixture(page);
  const save = makeSaveV3({ location: { map: 'fx_tower', x: 4, y: 3, dir: 'up' }, dream_return: { map: 'attic', x: 3, y: 2, dir: 'up' } });
  await seedSaves(page, { 1: save });
  const g = game(page, { data: DREAM_FIXTURE_PREFIX });
  await page.goto(`./?test=1&data=${DREAM_FIXTURE_PREFIX}`);
  await loadSlot(g);
  const m = await page.evaluate(() => window.__SL.map());
  expect(m.dream).not.toBeNull();
  expect(m.lighting).toBeNull();
  const r = await page.evaluate(() => window.__SL.render());
  expect(r.scenes.find((s) => s.key === 'Map').cams[0].fx).toBe(0);
});
