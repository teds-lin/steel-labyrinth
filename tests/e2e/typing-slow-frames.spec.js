// 打字機在掉幀時的防護（M7 發現）：Phaser 的 loop 計時器在一幀裡補觸發多次時（畫格間隔 ≥ 2 × CHAR_MS），
// 即使在回呼裡 remove()，補觸發迴圈結束後 hasDispatched 會被設回 false，下一幀還會多觸發一次。
// 那一次如果發生在對話已經關閉之後，會讀到 runner 為 null 而丟出 TypeError。
// 這裡直接模擬「多出來的那一次」：打字途中拿到計時器，關掉對話，再呼叫一次計時器的回呼。
import { test, expect } from './helpers.js';

const sessionState = (page) => page.evaluate(async () => {
  const { session: s } = await window.__slImport('./src/session.js');
  return { scene: s.scene, dlg: s.dialogueView?.text ?? null };
});

test('打字計時器在對話關閉、或打字結束後多觸發一次：不會丟出錯誤，也不會重畫選項', async ({ page }) => {
  await page.goto('./'); // 正常模式：打字機開啟（測試模式是瞬間顯示，沒有打字計時器）
  await page.waitForFunction(() => document.querySelector('canvas'));
  await expect.poll(async () => (await sessionState(page)).scene, { timeout: 15_000 }).toBe('Title');
  await page.waitForTimeout(400);
  await page.keyboard.press('Enter'); // 「新遊戲」是預設選項
  // 有其他起點時先出現子選單：「從頭開始」是預設選項
  // （正常模式沒有 window.__SL：直接看 TitleScene 是否進了子選單）
  const inSubmenu = () => page.evaluate(async () => {
    const { session: s } = await window.__slImport('./src/session.js');
    if (s.scene !== 'Title') return false;
    const { game: phaser } = await window.__slImport('./src/main.js');
    return phaser.scene.getScene('Title').inNewGameMenu === true;
  });
  await expect.poll(async () => (await sessionState(page)).scene === 'Name' || await inSubmenu(), { timeout: 10_000 }).toBe(true);
  if (await inSubmenu()) await page.keyboard.press('Enter');
  await expect.poll(async () => (await sessionState(page)).scene, { timeout: 10_000 }).toBe('Name');
  await page.fill('.sl-name-input', '小明');
  await page.press('.sl-name-input', 'Enter');
  await expect.poll(async () => (await sessionState(page)).dlg !== null, { timeout: 10_000 }).toBe(true);

  const r = await page.evaluate(async () => {
    const { game: phaser } = await window.__slImport('./src/main.js');
    const box = phaser.scene.getScene('UI').dialogue;
    const out = {};
    // 1. 打字途中：拿到計時器，快轉打完（finishTyping 會 remove 計時器），再模擬多觸發一次
    const t1 = box.typeTimer;
    out.hadTimer = !!t1;
    box.finishTyping();
    const textAfterFinish = box.text.text;
    try { t1.callback.apply(t1.callbackScope, t1.args); out.afterFinish = 'ok'; } catch (e) { out.afterFinish = String(e); }
    out.textUnchanged = box.text.text === textAfterFinish;
    // 2. 對話整段關閉之後：再模擬多觸發一次
    box.finish();
    try { t1.callback.apply(t1.callbackScope, t1.args); out.afterClose = 'ok'; } catch (e) { out.afterClose = String(e); }
    return out;
  });
  expect(r.hadTimer).toBe(true);
  expect(r.afterFinish).toBe('ok');
  expect(r.textUnchanged).toBe(true);
  expect(r.afterClose).toBe('ok');
});
