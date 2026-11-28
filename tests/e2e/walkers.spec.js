// M7 第 5 階段：地圖上的走路角色（24×32 紙娃娃）。
// 檢查：主角與 NPC 用走路圖、腳底對齊格子底部；走一格左右腳輪流、走完回到站立；深度依 y 排序；
// 跟 NPC 說話時 NPC 轉向主角、說完轉回朝下；所有走路圖都已產生，而且在地圖鏡頭下是整數倍。
import { test, expect, game, TEST_URL, seedSaves, makeSave } from './helpers.js';

const actors = (page) => page.evaluate(() => window.__SL.map()?.actors ?? null);

async function enterHallway(page) {
  await seedSaves(page, { 1: makeSave({ location: { map: 'hallway', x: 2, y: 1, dir: 'right' }, flags: { 'enter:attic': true, 'enter:hallway': true } }) });
  const g = game(page);
  await page.goto(TEST_URL);
  await g.waitScene('Title', 15_000);
  await g.key('ArrowDown');
  await g.key('Enter');
  await g.waitScene('Menu');
  await g.pickMenu('存檔 1');
  await g.waitScene('Map');
  for (let i = 0; i < 3 && (await g.dlg()); i++) await g.finishDialogue();
  return g;
}

test('主角與 NPC 是走路圖；走一格左右腳輪流、走完站立；越下面越前面', async ({ page }) => {
  const g = await enterHallway(page);
  let a = await actors(page);
  expect(a.player).toMatchObject({ key: 'walk:hero', frame: 'right0', originY: 0.625 });
  expect(a.npcs.obj_landlady).toMatchObject({ frame: 'down0', visible: true });
  // 位置仍是格子中心（提燈、鏡頭跟隨都以它為準）
  expect([a.player.x, a.player.y]).toEqual([2 * 24 + 12, 1 * 24 + 12]);

  await g.stepDir('right');
  a = await actors(page);
  expect(a.player.frame).toBe('right0');
  const foot1 = a.player.foot;
  await g.stepDir('down');
  a = await actors(page);
  expect(a.player.frame).toBe('down0');
  expect(a.player.foot).not.toBe(foot1); // 換腳
  expect([1, 2]).toContain(a.player.foot);

  // 深度依 y：主角在房東（y=2）那一列時，比上一列的自己更前面；和房東同列時深度相同
  const landlady = a.npcs.obj_landlady.depth;
  expect(a.player.depth).toBeCloseTo(landlady, 6);
  await g.stepDir('down');
  a = await actors(page);
  expect(a.player.depth).toBeGreaterThan(landlady);
  expect(a.player.depth).toBeLessThan(12); // 在霧與黑暗層之下
});

test('走路途中前半段是踏步格、後半段回到站立（1-0-2-0）', async ({ page }) => {
  await enterHallway(page);
  // 每個畫格取樣主角的格名（取樣在頁面裡跑，按鍵由 Playwright 送出）
  await page.evaluate(() => {
    window.__walkFrames = [];
    const t0 = performance.now();
    const tick = () => {
      const f = window.__SL.map().actors.player.frame;
      if (window.__walkFrames[window.__walkFrames.length - 1] !== f) window.__walkFrames.push(f);
      if (performance.now() - t0 < 1500) requestAnimationFrame(tick);
    };
    requestAnimationFrame(tick);
  });
  await page.keyboard.press('ArrowRight');
  await page.waitForTimeout(1600);
  const frames = await page.evaluate(() => window.__walkFrames);
  expect(frames[0]).toBe('right0');
  expect(frames).toContain('right1');
  expect(frames[frames.length - 1]).toBe('right0');
});

test('跟 NPC 說話時 NPC 轉向主角，說完轉回朝下', async ({ page }) => {
  const g = await enterHallway(page);
  await g.useOn('obj_landlady');
  const dir = (await g.st()).location.dir;
  const facing = { up: 'down', down: 'up', left: 'right', right: 'left' }[dir];
  expect((await actors(page)).npcs.obj_landlady.frame).toBe(`${facing}0`);
  await g.finishDialogue();
  await expect.poll(async () => (await actors(page)).npcs.obj_landlady.frame).toBe('down0');
});

test('主角與目前地圖的走路圖都已產生；地圖鏡頭下走路圖是整數倍', async ({ page }) => {
  await enterHallway(page);
  const art = await page.evaluate(() => window.__SL.art());
  expect(art.missingTextures).toEqual([]);
  const r = await page.evaluate(() => window.__SL.render());
  const map = r.scenes.find((s) => s.key === 'Map');
  expect(map.offenders).toEqual([]);
  // 走路圖確實在檢查範圍內（貼圖鍵 walk:…）
  const keys = await page.evaluate(async () => {
    const { game: phaser } = await window.__slImport('./src/main.js');
    return phaser.scene.getScene('Map').children.list.filter((o) => o.texture?.key?.startsWith('walk:')).map((o) => o.texture.key);
  });
  expect(keys).toEqual(expect.arrayContaining(['walk:hero', 'walk:landlady']));
  // NPC 的走路圖在進地圖時才產生：沒去過的地圖（港口的船夫）還沒有貼圖
  const boatman = await page.evaluate(async () => {
    const { game: phaser } = await window.__slImport('./src/main.js');
    return phaser.textures.exists('walk:boatman');
  });
  expect(boatman).toBe(false);
});

test('換地圖時清掉舊地圖的人物；回來時重新產生，而且不會重複', async ({ page }) => {
  const g = await enterHallway(page);
  const walkImages = () => page.evaluate(async () => {
    const { game: phaser } = await window.__slImport('./src/main.js');
    return phaser.scene.getScene('Map').children.list.filter((o) => o.active && o.texture?.key?.startsWith('walk:')).map((o) => o.texture.key).sort();
  });
  expect(await walkImages()).toEqual(['walk:hero', 'walk:landlady']);
  await g.takeExit('street');
  await expect.poll(async () => (await g.st()).location.map).toBe('street');
  for (let i = 0; i < 5 && (await g.dlg()); i++) await g.finishDialogue();
  await expect.poll(walkImages).toEqual(['walk:hero', 'walk:white_lamp_man']);
  expect(Object.keys((await actors(page)).npcs)).toEqual(['obj_whitelamp_man']);
  await g.takeExit('hallway');
  await expect.poll(async () => (await g.st()).location.map).toBe('hallway');
  for (let i = 0; i < 3 && (await g.dlg()); i++) await g.finishDialogue();
  await expect.poll(walkImages).toEqual(['walk:hero', 'walk:landlady']);
  expect((await actors(page)).npcs.obj_landlady).toMatchObject({ frame: 'down0', visible: true, tinted: false });
});
