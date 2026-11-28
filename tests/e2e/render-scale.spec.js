// M7 畫面地基：畫布用 2 倍解析度（720×1280）繪製，遊戲邏輯維持 360×640。
// 檢查：畫布尺寸、各場景鏡頭倍率、所有像素圖（NEAREST 貼圖）的實際放大倍率都是整數、DOM 輸入框位置沒有跑掉。
import { test, expect, game, TEST_URL, seedSaves, makeSave } from './helpers.js';

const render = (page) => page.evaluate(() => window.__SL.render());

/** 指定場景的報告；offenders 是放大倍率不是整數的像素圖。 */
async function sceneReport(page, key) {
  const r = await render(page);
  const sc = r.scenes.find((s) => s.key === key);
  expect(sc, `場景 ${key} 不在報告裡：${r.scenes.map((s) => s.key)}`).toBeTruthy();
  return sc;
}

test('畫布是 720×1280；標題畫面的鏡頭放大 2 倍、以左上角為原點；像素圖都是整數倍', async ({ page }) => {
  const g = game(page);
  await page.goto(TEST_URL);
  await g.waitScene('Title', 15_000);
  const r = await render(page);
  expect(r.canvas).toEqual({ w: 720, h: 1280 });
  const title = await sceneReport(page, 'Title');
  expect(title.cams[0]).toMatchObject({ zoom: 2, originX: 0, originY: 0, x: 0, y: 0, w: 720, h: 1280 });
  expect(title.offenders).toEqual([]);
  // 畫布最後縮放到螢幕用平滑縮放（不是 Phaser pixelArt 預設的 pixelated）
  expect(await page.evaluate(() => getComputedStyle(document.querySelector('canvas')).imageRendering)).toBe('auto');
  // 標題用的像素字型真的載入了（不是退回系統字型）
  expect(await page.evaluate(() => document.fonts.check('18px "SL Pixel"', '鋼鐵迷都'))).toBe(true);
  expect(await page.evaluate(() => [...document.fonts].some((f) => f.family.replace(/"/g, '') === 'SL Pixel' && f.status === 'loaded'))).toBe(true);
});

test('地圖鏡頭放大 3 倍（1.5 × 2），可視範圍是 MAP_VIEW × 2；HUD 放大 2 倍；像素圖都是整數倍', async ({ page }) => {
  await seedSaves(page, { 1: makeSave({ location: { map: 'street', x: 6, y: 3, dir: 'down' }, flags: { 'enter:attic': true, 'enter:hallway': true, 'enter:street': true } }) });
  const g = game(page);
  await page.goto(TEST_URL);
  await g.waitScene('Title', 15_000);
  await g.key('ArrowDown');
  await g.key('Enter');
  await g.waitScene('Menu');
  await g.pickMenu('存檔 1');
  await g.waitScene('Map');
  if (await g.dlg()) await g.finishDialogue();
  const map = await sceneReport(page, 'Map');
  expect(map.cams[0]).toMatchObject({ zoom: 3, x: 0, y: 124, w: 720, h: 816 });
  expect(map.offenders).toEqual([]);
  const ui = await sceneReport(page, 'UI');
  expect(ui.cams[0]).toMatchObject({ zoom: 2, originX: 0, originY: 0 });
  expect(ui.offenders).toEqual([]);
  // 反向檢查：故意把地圖鏡頭設成 2.5 倍，檢查要抓得到非整數倍的像素圖（確認檢查本身有在運作）
  await page.evaluate(async () => {
    const { game: phaser } = await window.__slImport('./src/main.js');
    phaser.scene.getScene('Map').cameras.main.setZoom(2.5);
  });
  const bad = await sceneReport(page, 'Map');
  expect(bad.offenders.length).toBeGreaterThan(0);
  expect(bad.offenders.some((o) => o.key.startsWith('tile:'))).toBe(true);
});

test('戰鬥與選單畫面的像素圖都是整數倍', async ({ page }) => {
  const save = {
    ...makeSave(), schema_version: 2, lineage: { id: 'trace', rank: 9 }, location: { map: 'dock', x: 1, y: 6, dir: 'right' },
    flags: { 'enter:office': true, 'enter:training': true, 'enter:dock': true, 'enter:warehouse': true, drank_potion: true, sparred: true },
    items: { revolver: 1, bandage: 2 }, echo: { charges: 2 }, collapse: 10, chapter: 'chapter2', chapter_done: ['prologue', 'chapter1'],
    party: [{ id: 'hero', hp: null, sp: null }, { id: 'ada', hp: null, sp: null }], ammo: 12, pending: null,
  };
  await seedSaves(page, { 1: save });
  const g = game(page);
  await page.goto(TEST_URL);
  await g.waitScene('Title', 15_000);
  await g.key('ArrowDown');
  await g.key('Enter');
  await g.waitScene('Menu');
  await g.pickMenu('存檔 1');
  await g.waitScene('Map');
  if (await g.dlg()) await g.finishDialogue();
  await g.key('Escape');
  await g.waitScene('Menu');
  expect((await sceneReport(page, 'Menu')).offenders).toEqual([]);
  await g.key('Escape');
  await g.waitScene('Map');
  await page.evaluate(async () => {
    const { game: phaser } = await window.__slImport('./src/main.js');
    phaser.scene.getScene('Map').doBattle('enc_dock_1');
  });
  await g.waitScene('Battle');
  await g.battleWait();
  const battle = await sceneReport(page, 'Battle');
  expect(battle.cams[0]).toMatchObject({ zoom: 2, originX: 0, originY: 0 });
  expect(battle.offenders).toEqual([]);
});

test('名字輸入框（DOM）仍在邏輯座標 (180, 230) 的位置', async ({ page }) => {
  const g = game(page);
  await page.goto(TEST_URL);
  await g.waitScene('Title', 15_000);
  await g.key('Enter'); // 新遊戲
  await g.waitScene('Name');
  const input = page.locator('.sl-name-input');
  await expect(input).toBeVisible();
  const box = await page.locator('canvas').boundingBox();
  const ib = await input.boundingBox();
  const cx = ((ib.x + ib.width / 2 - box.x) / box.width) * 360;
  const cy = ((ib.y + ib.height / 2 - box.y) / box.height) * 640;
  expect(Math.abs(cx - 180)).toBeLessThan(2);
  expect(Math.abs(cy - 230)).toBeLessThan(2);
});

test('像素字遇到沒收錄的字（例如玩家自取的名字）整段改用一般字型，換回收錄的字又用回像素字型', async ({ page }) => {
  const g = game(page);
  await page.goto(TEST_URL);
  await g.waitScene('Title', 15_000);
  const r = await page.evaluate(async () => {
    const { game: phaser } = await window.__slImport('./src/main.js');
    const { addPixelText } = await window.__slImport('./src/ui/widgets.js');
    const sc = phaser.scene.getScene('Title');
    const t = addPixelText(sc, 0, 0, '龘', { n: 3, outline: '#000000' });
    const fam = () => t.style.fontFamily;
    const filter = () => t.texture.source[0].scaleMode; // 0＝LINEAR、1＝NEAREST
    const a = { fam: fam(), filter: filter() };
    t.setText('鋼鐵迷都');
    const b = { fam: fam(), filter: filter() };
    t.setText('艾琳與龘');
    const c = { fam: fam(), filter: filter() };
    t.destroy();
    return { a, b, c };
  });
  expect(r.a.fam).not.toMatch(/SL Pixel/);
  expect(r.a.filter).toBe(0);
  expect(r.b.fam).toMatch(/^"SL Pixel"/);
  expect(r.b.filter).toBe(1);
  expect(r.c.fam).not.toMatch(/SL Pixel/);
});

test('像素字型晚到（超過 BootScene 的 2.5 秒）：標題先用一般字型，字型載入後自動換回像素字型', async ({ page }) => {
  // 字型請求先扣住，由測試確認標題用的是一般字型之後才放行（不靠猜延遲多久：開了 route 之後資料載入也會變慢）
  let release;
  const held = new Promise((r) => { release = r; });
  await page.route(/fonts\/sl-pixel\.woff2/, async (route) => {
    await held;
    await route.continue();
  });
  const g = game(page);
  await page.goto(TEST_URL, { waitUntil: 'commit' }); // 字型被扣住時 load 事件不會觸發
  await g.waitScene('Title', 20_000);
  const fam = () => page.evaluate(async () => {
    const { game: phaser } = await window.__slImport('./src/main.js');
    const logo = phaser.scene.getScene('Title').children.list.find((o) => o.type === 'Text' && o.text === '鋼鐵迷都');
    return logo ? logo.style.fontFamily : null;
  });
  expect(await page.evaluate(async () => (await window.__slImport('./src/ui/pixel-font.js')).pixelFontReady())).toBe(false);
  expect(await fam()).not.toMatch(/SL Pixel/);
  release();
  await page.waitForFunction(() => [...document.fonts].some((f) => f.family.replace(/"/g, '') === 'SL Pixel' && f.status === 'loaded'), null, { timeout: 20_000 });
  await expect.poll(fam, { timeout: 3_000 }).toMatch(/^"SL Pixel"/);
});
