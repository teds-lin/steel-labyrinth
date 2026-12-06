// 開機時等字型的上限（web/src/boot-wait.js，BootScene 使用）：
// 資料載入與驗證完成後最多再等 300 ms；總上限仍是 2.5 秒（從開始等字型算起）；開發版與正式版相同。
// Phaser 的文字畫好後不會因為字型晚到而重畫，所以這裡只決定「什麼時候開始畫」。
import { describe, it, expect, vi, beforeEach, afterEach } from 'vitest';
import { readFileSync } from 'node:fs';
import { fontDeadline, FONT_WAIT_TOTAL_MS, FONT_WAIT_AFTER_DATA_MS } from '../../web/src/boot-wait.js';

const never = () => new Promise(() => {});
/** 在 ms 毫秒後 resolve（或 reject）的 promise。 */
const after = (ms, { reject = false } = {}) => new Promise((res, rej) => setTimeout(() => (reject ? rej(new Error('x')) : res('ok')), ms));

/** 回傳 fontDeadline 在第幾毫秒 resolve（用假計時器，每次推進 10 ms）。 */
async function settleTime(fonts, data) {
  let doneAt = null;
  const start = Date.now();
  fontDeadline(fonts, data).then(() => { doneAt = Date.now() - start; });
  for (let t = 0; t <= 6000 && doneAt === null; t += 10) await vi.advanceTimersByTimeAsync(10);
  return doneAt;
}

beforeEach(() => { vi.useFakeTimers(); });
afterEach(() => { vi.useRealTimers(); });

describe('fontDeadline', () => {
  it('常數：總上限 2.5 秒、資料好了之後最多再等 300 ms', () => {
    expect(FONT_WAIT_TOTAL_MS).toBe(2500);
    expect(FONT_WAIT_AFTER_DATA_MS).toBe(300);
  });

  it('字型先好：字型好了就結束（不必等資料）', async () => {
    expect(await settleTime(after(200), never())).toBe(200);
  });

  it('字型很慢、資料在 500 ms 好：800 ms 結束（不是 2.5 秒）', async () => {
    expect(await settleTime(never(), after(500))).toBe(800);
  });

  it('資料好了之後字型才在 100 ms 內到：字型到了就結束', async () => {
    expect(await settleTime(after(600), after(500))).toBe(600);
  });

  it('資料一直沒好、字型也沒好：總上限 2.5 秒', async () => {
    expect(await settleTime(never(), never())).toBe(2500);
  });

  it('資料在 2400 ms 才好：仍以總上限 2.5 秒為準', async () => {
    expect(await settleTime(never(), after(2400))).toBe(2500);
  });

  it('字型載入失敗：當作好了，不丟錯', async () => {
    expect(await settleTime(after(100, { reject: true }), never())).toBe(100);
  });

  it('資料載入失敗（reject）：也算資料階段結束，300 ms 後結束、不丟錯', async () => {
    expect(await settleTime(never(), after(400, { reject: true }))).toBe(700);
  });
});

describe('BootScene 使用 fontDeadline', () => {
  it('等字型時把資料載入（含驗證）的 promise 交給 fontDeadline', () => {
    const src = readFileSync(new URL('../../web/src/scenes/BootScene.js', import.meta.url), 'utf8');
    expect(src).toMatch(/import \{[^}]*fontDeadline[^}]*\} from '\.\.\/boot-wait\.js'/);
    expect(src).toMatch(/fontDeadline\(/);
    expect(src).toMatch(/waitFonts\(data\)/);
  });
});
