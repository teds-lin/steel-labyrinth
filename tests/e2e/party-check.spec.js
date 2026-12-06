// 隊伍上限檢查（partyOverflow）在本機開發／E2E（ASSET_VERSION 'dev'）照跑：?data= 指向會超員的測試資料
// （正式 web/data 加三名測試隊友在開場一次入隊，見 tests/lib/bad-data.js）→ 開機顯示「遊戲資料載入失敗」。
// 正式版略過這項檢查的行為由 stamped-build.spec.js 測（發布版的複本）。
// 這裡會故意製造載入失敗（BootScene 會 console.error），所以不用 helpers.js 的 test（它要求整個測試沒有 console error）。
import { test, expect } from '@playwright/test';
import { overflowPatch, routePatched } from '../lib/bad-data.js';

const PREFIX = '__fixture/overflow/';

test('dev：會超員的資料在開機時被擋下，顯示「遊戲資料載入失敗」並列出隊伍上限', async ({ page }, testInfo) => {
  test.skip(testInfo.project.name !== 'desktop', '只跑 desktop');
  test.skip(!!process.env.E2E_BASE_URL, '線上是正式版，開機不跑隊伍上限檢查');
  await routePatched(page, PREFIX, overflowPatch);
  await page.goto(`./?test=1&data=${PREFIX}`);
  const box = page.locator('#boot-error');
  await expect(box).toBeVisible({ timeout: 20_000 });
  await expect(box).toContainText('遊戲資料載入失敗');
  await expect(box).toContainText('隊伍上限');
  await expect(box).toContainText('test_ally_a');
  expect(await page.evaluate(() => window.__SL?.currentScene?.() ?? null)).not.toBe('Title');
});
