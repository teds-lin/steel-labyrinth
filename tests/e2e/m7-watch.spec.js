// M7 待觀察清單與 M6 遺留項目的修正：
// - 對空地按調查：給一句「這裡沒什麼特別的」，不是毫無反應。
// - 戰鬥隊伍列的狀態太多：分頁輪播（每頁結尾「›」），不再把第三個以後截成「…」。
// - Canvas 渲染器（WebGL 不能用的裝置）：暗角、邊緣淡出、崩解的冷色、殘響的褐色都有替代畫法，而且沒有錯誤。
import { test, expect, game, TEST_URL, seedSaves, makeSave } from './helpers.js';

const HALLWAY = { map: 'hallway', x: 2, y: 1, dir: 'right' };
const FLAGS = { 'enter:attic': true, 'enter:hallway': true, 'enter:street': true };

async function enter(page, save, url = TEST_URL) {
  await seedSaves(page, { 1: makeSave(save) });
  const g = game(page);
  await page.goto(url);
  await g.waitScene('Title', 15_000);
  await g.key('ArrowDown');
  await g.key('Enter');
  await g.waitScene('Menu');
  await g.pickMenu('存檔 1');
  await g.waitScene('Map');
  for (let i = 0; i < 3 && (await g.dlg()); i++) await g.finishDialogue();
  return g;
}

test('對空地按調查：顯示「這裡沒什麼特別的」，不開對話、不改狀態', async ({ page }) => {
  const g = await enter(page, { location: HALLWAY, flags: FLAGS });
  const before = await g.st();
  await g.act('investigate');
  await page.waitForFunction(() => window.__SL.hud()?.toast === '這裡沒什麼特別的');
  expect(await g.dlg()).toBeFalsy();
  expect((await g.st()).location).toEqual(before.location);
});

test('戰鬥隊伍列的狀態太多時分頁輪播，每一頁都看得到、結尾有「›」', async ({ page }) => {
  await enter(page, { location: HALLWAY, flags: FLAGS });
  await page.evaluate(async () => {
    const { game: phaser } = await window.__slImport('./src/main.js');
    phaser.scene.getScene('Map').doBattle('enc_dock_1');
  });
  const g = game(page);
  await g.waitScene('Battle');
  await g.battleWait();
  // 直接給主角四個狀態（只測畫面，不經過戰鬥規則）
  const shown = await page.evaluate(async () => {
    const { game: phaser } = await window.__slImport('./src/main.js');
    const scene = phaser.scene.getScene('Battle');
    const hero = scene.b.units.find((u) => u.side !== 'enemy');
    hero.status = { ...hero.status, confuse: 2, sleep: 1 };
    hero.mods = { ...hero.mods, 'buff:atk': { turns: 2 }, 'debuff:def': { turns: 2 } };
    scene.refreshAll();
    const read = () => {
      const u = window.__SL.battle().units.find((x) => x.uid === hero.uid);
      return { pages: u.statusPages, text: u.statusShown };
    };
    const first = read();
    scene.nextStatusPage();
    const second = read();
    // 選目標時暫停輪播
    const mode = scene.mode;
    scene.mode = 'target';
    scene.nextStatusPage();
    const duringTarget = read();
    scene.mode = mode;
    return { first, second, duringTarget };
  });
  expect(shown.first.pages.length).toBeGreaterThan(1);
  expect(shown.first.text).toBe(shown.first.pages[0]);
  expect(shown.first.text.endsWith('›')).toBe(true);
  expect(shown.first.text).not.toContain('…');
  expect(shown.second.text).toBe(shown.first.pages[1]);
  expect(shown.duringTarget.text).toBe(shown.second.text);
  // 四個狀態都出現在某一頁
  const all = shown.first.pages.join(' ');
  for (const s of ['混亂2', '睡眠1', '攻擊↑', '防禦↓']) expect(all).toContain(s);
});

test('Canvas 渲染器：暗角、邊緣淡出、崩解冷色、殘響褐色都有替代畫法，沒有錯誤', async ({ page }) => {
  const errs = [];
  page.on('pageerror', (e) => errs.push(e.message));
  page.on('console', (m) => m.type() === 'error' && errs.push(m.text()));
  const g = await enter(page, { location: { map: 'street', x: 6, y: 3, dir: 'down' }, collapse: 80, flags: FLAGS }, `${TEST_URL}&renderer=canvas`);
  const info = await page.evaluate(async () => {
    const { game: phaser } = await window.__slImport('./src/main.js');
    return { type: phaser.renderer.type, canvas: Phaser.CANVAS, map: window.__SL.map() };
  });
  expect(info.type).toBe(info.canvas);
  expect(info.map.lighting).toMatchObject({ renderer: 'canvas', vignette: true, edges: true });
  expect(info.map.signature.collapseFx).toBe(false); // 沒有後製特效
  expect(info.map.signature.collapseLayer).toBeGreaterThan(0.3); // 改用冷色層
  // 色層和暗角每一格都對齊鏡頭（不會在走路時慢一格）；色層在夢境的霧（20）之上
  await page.evaluate(async () => {
    const { game: phaser } = await window.__slImport('./src/main.js');
    const scene = phaser.scene.getScene('Map');
    const cam = scene.cameras.main;
    window.__lag = { frames: 0, max: 0, depth: scene.signature.collapseLayer.depth };
    window.__lagFn = () => {
      const v = cam.worldView;
      for (const o of [scene.lighting.vignetteImg, scene.signature.collapseLayer]) {
        window.__lag.max = Math.max(window.__lag.max, Math.abs(o.x - v.centerX), Math.abs(o.y - v.centerY), Math.abs(o.displayWidth - v.width));
      }
      window.__lag.frames += 1;
    };
    phaser.events.on('postrender', window.__lagFn);
  });
  // 走一步、對空地殘響、調查：都不出錯
  await g.stepDir('left');
  await g.act('echo');
  await g.act('investigate');
  await page.waitForTimeout(300);
  const lag = await page.evaluate(async () => {
    const { game: phaser } = await window.__slImport('./src/main.js');
    phaser.events.off('postrender', window.__lagFn);
    return window.__lag;
  });
  expect(lag.frames).toBeGreaterThan(5);
  expect(lag.max).toBe(0);
  expect(lag.depth).toBeGreaterThan(20);
  // 換地圖（clear）時移除這張地圖的邊緣貼圖，不會越積越多
  const edges = await page.evaluate(async () => {
    const { game: phaser } = await window.__slImport('./src/main.js');
    const scene = phaser.scene.getScene('Map');
    const key = scene.lighting.edgesKey;
    const before = phaser.textures.exists(key);
    scene.lighting.clear();
    const after = phaser.textures.exists(key);
    scene.buildMap();
    return { key, before, after };
  });
  expect(edges).toMatchObject({ before: true, after: false });
  expect(errs).toEqual([]);
});
