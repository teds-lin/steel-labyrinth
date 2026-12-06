// 開機時等字型的上限（BootScene 使用；抽出來是為了能用假計時器測試）。
// Phaser 的文字畫好後不會因為字型晚到而重畫，所以開機會先等字型一下；但慢網路時 Google 字型可能要好幾秒，
// 不能讓玩家一直看著「載入中」：資料載入與驗證完成後最多再等 FONT_WAIT_AFTER_DATA_MS，
// 總上限仍是 FONT_WAIT_TOTAL_MS（從開始等字型算起）。開發版與正式版相同。

export const FONT_WAIT_TOTAL_MS = 2500;
export const FONT_WAIT_AFTER_DATA_MS = 300;

const sleep = (ms) => new Promise((r) => setTimeout(r, ms));
/** 不論成功或失敗都 resolve（字型或資料載入失敗不在這裡處理）。 */
const settled = (p) => Promise.resolve(p).then(() => {}, () => {});

/**
 * fonts：字型載入的 promise；dataReady：資料載入（含驗證）的 promise。
 * 回傳的 promise 在下列最早的時間點 resolve（絕不 reject）：字型好了、總上限到了、資料好了之後再過 afterDataMs。
 */
export function fontDeadline(fonts, dataReady, { totalMs = FONT_WAIT_TOTAL_MS, afterDataMs = FONT_WAIT_AFTER_DATA_MS } = {}) {
  return Promise.race([
    settled(fonts),
    sleep(totalMs),
    settled(dataReady).then(() => sleep(afterDataMs)),
  ]);
}
