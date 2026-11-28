// M7 對話頭像：講者有頭像時顯示在對話框右上（站在框後面）、旁白與沒有頭像的講者不顯示、選項節點不顯示；
// 頭像是 96×96 像素圖，在 UI 鏡頭下是整數倍；每張資料裡的頭像都載入成貼圖。
import { test, expect, game, TEST_URL, seedSaves, makeSave } from './helpers.js';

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

  // 每張頭像都載入成貼圖，尺寸 96×96
  const loaded = await page.evaluate(async () => {
    const { game: phaser } = await window.__slImport('./src/main.js');
    const { session } = await window.__slImport('./src/session.js');
    return session.data.portraits.map((p) => {
      const t = phaser.textures.exists(`portrait:${p.id}`) ? phaser.textures.get(`portrait:${p.id}`).getSourceImage() : null;
      return { id: p.id, w: t?.width ?? 0, h: t?.height ?? 0 };
    });
  });
  expect(loaded.length).toBeGreaterThanOrEqual(19);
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
