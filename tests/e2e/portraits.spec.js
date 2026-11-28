// M7 對話頭像：講者有頭像時顯示在對話框右上（站在框後面）、旁白與沒有頭像的講者不顯示、選項節點不顯示；
// 頭像是 96×96 像素圖，在 UI 鏡頭下是整數倍；每張資料裡的頭像都載入成貼圖。
import { test, expect, game, TEST_URL, seedSaves, makeSave } from './helpers.js';
import { useDreamFixture, DREAM_FIXTURE_PREFIX } from './dream-fixture.js';

const loadedPortraits = (page) => page.evaluate(async () => {
  const { game: phaser } = await window.__slImport('./src/main.js');
  const { session } = await window.__slImport('./src/session.js');
  return { total: session.data.portraits.length, loaded: session.data.portraits.filter((p) => phaser.textures.exists(`portrait:${p.id}`)).length };
});

const DLG = {
  id: 't_portraits', start: 'n1', nodes: [
    { id: 'n1', speaker: '{name}', text: '主角說話。', next: 'n2' },
    { id: 'n2', speaker: '馬洛', text: '馬洛說話。', next: 'n3' },
    { id: 'n3', speaker: '白燈的男人', text: '同一個人，共用頭像。', next: 'n4' },
    { id: 'n4', speaker: '路人', text: '沒有頭像的講者。', next: 'n5' },
    { id: 'n5', speaker: null, text: '旁白。', next: 'n6' },
    { id: 'n6', speaker: '馬洛', text: '要選哪個？', choices: [{ text: '好', next: 'END' }] },
  ],
};

test('對話頭像：依講者顯示、整數倍、全部載入', async ({ page }) => {
  await seedSaves(page, { 1: makeSave({ location: { map: 'street', x: 6, y: 3, dir: 'down' }, flags: { 'enter:attic': true, 'enter:hallway': true, 'enter:street': true } }) });
  const g = game(page);
  await page.goto(TEST_URL);
  await g.waitScene('Title', 15_000);
  await g.key('ArrowDown');
  await g.key('Enter');
  await g.waitScene('Menu');
  await g.pickMenu('存檔 1');
  await g.waitScene('Map');
  await page.waitForTimeout(300);

  // 每張頭像都載入成貼圖（背景載入，可能稍晚），尺寸 96×96
  await expect.poll(async () => { const r = await loadedPortraits(page); return r.total > 0 && r.loaded === r.total; }, { timeout: 8_000 }).toBe(true);
  const loaded = await page.evaluate(async () => {
    const { game: phaser } = await window.__slImport('./src/main.js');
    const { session } = await window.__slImport('./src/session.js');
    return session.data.portraits.map((p) => {
      const t = phaser.textures.exists(`portrait:${p.id}`) ? phaser.textures.get(`portrait:${p.id}`).getSourceImage() : null;
      return { id: p.id, w: t?.width ?? 0, h: t?.height ?? 0 };
    });
  });
  expect(loaded.length).toBeGreaterThanOrEqual(18);
  for (const p of loaded) expect(p, p.id).toMatchObject({ w: 96, h: 96 });

  await page.evaluate(async (dlg) => {
    const { game: phaser } = await window.__slImport('./src/main.js');
    phaser.scene.getScene('UI').dialogue.play(dlg);
  }, DLG);

  const expected = ['hero', 'marlo', 'marlo', null, null, null];
  for (let i = 0; i < expected.length; i++) {
    await expect.poll(() => g.dlg().then((d) => d?.text), { timeout: 5_000 }).toBe(DLG.nodes[i].text.replace('{name}', ''));
    const d = await g.dlg();
    expect(d.portrait, `第 ${i + 1} 句（${DLG.nodes[i].speaker}）`).toBe(expected[i]);
    if (process.env.PORTRAIT_SHOT && i < 2) await page.screenshot({ path: `${process.env.PORTRAIT_SHOT}/portrait-${test.info().project.name}-${i}.png` });
    if (i === 1) {
      const ui = (await page.evaluate(() => window.__SL.render())).scenes.find((s) => s.key === 'UI');
      expect(ui.offenders).toEqual([]);
    }
    if (i < expected.length - 1) {
      const before = (await page.evaluate(() => window.__SL.dialogueSeq())).seq;
      await g.key('Enter');
      await expect.poll(() => page.evaluate(() => window.__SL.dialogueSeq().seq), { timeout: 5_000 }).toBeGreaterThan(before);
    }
  }
});

test('頭像載入卡住：照常進標題（不等逾時）、對話照常、只是沒有頭像', async ({ page }) => {
  // 頭像的請求一直不回應（網路很慢或卡住）。不用 abort／404：瀏覽器和 Phaser 會印 console error，測試框架會當成失敗；
  // 真的載入失敗時也只是印錯誤、沒有頭像，流程和這裡一樣（loader 一樣會發出 complete）。
  await page.route('**/portraits/*.png*', () => new Promise(() => {}));
  const g = game(page);
  const t0 = Date.now();
  await page.goto(TEST_URL);
  await g.waitScene('Title', 15_000);
  expect(Date.now() - t0, '頭像在背景載入，不能讓標題等到逾時').toBeLessThan(8_000);
  await g.key('Enter');
  await g.waitScene('Name');
  await page.fill('.sl-name-input', '小明');
  await page.press('.sl-name-input', 'Enter');
  await g.waitDialogue();
  const d = await g.dlg();
  expect(d.portrait).toBeNull();
  expect((await loadedPortraits(page)).loaded).toBe(0);
});

test('測試資料模式（?data=__fixture/dream/）也載得到頭像：PNG 原樣轉發，不當成 JSON', async ({ page }) => {
  await useDreamFixture(page);
  const g = game(page);
  await page.goto(`${TEST_URL}&data=${DREAM_FIXTURE_PREFIX}`);
  await g.waitScene('Title', 15_000);
  await expect.poll(async () => { const r = await loadedPortraits(page); return r.total > 0 && r.loaded === r.total; }, { timeout: 8_000 }).toBe(true);
});
