// 像素字型的後處理：二值化（去掉半透明邊緣）＋方正的像素外框。純函式，直接操作 RGBA 陣列。
import { describe, it, expect, beforeAll } from 'vitest';

let crispen;
beforeAll(async () => {
  globalThis.window ??= { location: { search: '', hostname: 'localhost' }, devicePixelRatio: 1 };
  ({ crispen } = await import('../../web/src/ui/pixel-font.js'));
});

/** 建一張 w×h 的透明畫布，在 (x, y) 放顏色 rgb、透明度 a 的點。 */
function img(w, h, dots = []) {
  const data = new Uint8ClampedArray(w * h * 4);
  for (const [x, y, a, rgb = [255, 255, 255]] of dots) {
    const i = (y * w + x) * 4;
    data.set([...rgb, a], i);
  }
  return data;
}
const alphaAt = (d, w, x, y) => d[(y * w + x) * 4 + 3];
const rgbAt = (d, w, x, y) => [...d.slice((y * w + x) * 4, (y * w + x) * 4 + 3)];

describe('crispen', () => {
  it('二值化：透明度 ≥ 128 變成完全不透明，< 128 變成完全透明；顏色保留', () => {
    const d = img(3, 1, [[0, 0, 200, [240, 210, 160]], [1, 0, 100], [2, 0, 128]]);
    crispen(d, 3, 1, {});
    expect(alphaAt(d, 3, 0, 0)).toBe(255);
    expect(rgbAt(d, 3, 0, 0)).toEqual([240, 210, 160]);
    expect(alphaAt(d, 3, 1, 0)).toBe(0);
    expect(alphaAt(d, 3, 2, 0)).toBe(255);
  });

  it('外框：往八個方向各擴 radius 格，畫成外框色；字本身不被蓋掉', () => {
    const w = 7;
    const h = 7;
    const d = img(w, h, [[3, 3, 255, [255, 255, 255]]]);
    crispen(d, w, h, { radius: 2, outline: [10, 20, 30] });
    // 中心仍是字的顏色
    expect(rgbAt(d, w, 3, 3)).toEqual([255, 255, 255]);
    // 2 格內（含對角）都是外框色
    for (const [x, y] of [[1, 1], [5, 5], [1, 3], [3, 5], [5, 1], [2, 4]]) {
      expect(alphaAt(d, w, x, y), `${x},${y}`).toBe(255);
      expect(rgbAt(d, w, x, y), `${x},${y}`).toEqual([10, 20, 30]);
    }
    // 超過 2 格的地方仍透明
    for (const [x, y] of [[0, 0], [6, 6], [0, 3], [3, 0]]) expect(alphaAt(d, w, x, y), `${x},${y}`).toBe(0);
  });

  it('沒有外框色時只做二值化；半透明的雜點不會長出外框', () => {
    const w = 5;
    const d = img(w, 5, [[2, 2, 60]]);
    crispen(d, w, 5, { radius: 1, outline: [0, 0, 0] });
    for (let y = 0; y < 5; y++) for (let x = 0; x < w; x++) expect(alphaAt(d, w, x, y)).toBe(0);
  });
});
