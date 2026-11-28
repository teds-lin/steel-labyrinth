// M7 畫面地基：畫布用 RENDER_SCALE 倍解析度繪製，遊戲邏輯維持 360×640。
// 像素圖只能用整數倍放大（格子大小才會一致），文字貼圖解析度要剛好對上畫布（不多不少，才不會被再縮放一次）。
import { describe, it, expect, beforeAll } from 'vitest';
import { readFileSync } from 'node:fs';
import { fileURLToPath } from 'node:url';

let config;
let render;
beforeAll(async () => {
  globalThis.window ??= { location: { search: '', hostname: 'localhost' }, devicePixelRatio: 1 };
  config = await import('../../web/src/config.js');
  render = await import('../../web/src/render.js');
});

describe('畫布倍率', () => {
  it('RENDER_SCALE 是 ≥ 2 的整數，畫布尺寸＝邏輯尺寸 × 倍率', () => {
    const { RENDER_SCALE, WIDTH, HEIGHT, CANVAS_W, CANVAS_H } = config;
    expect(Number.isInteger(RENDER_SCALE)).toBe(true);
    expect(RENDER_SCALE).toBeGreaterThanOrEqual(2);
    expect(WIDTH).toBe(360);
    expect(HEIGHT).toBe(640);
    expect(CANVAS_W).toBe(WIDTH * RENDER_SCALE);
    expect(CANVAS_H).toBe(HEIGHT * RENDER_SCALE);
  });

  it('地圖鏡頭的實際放大倍率（MAP_ZOOM × RENDER_SCALE）是整數', () => {
    expect(Number.isInteger(config.MAP_ZOOM * config.RENDER_SCALE)).toBe(true);
  });

  it('文字貼圖解析度＝RENDER_SCALE（與螢幕無關，避免高解析度文字被畫布再縮小一次）', () => {
    expect(config.TEXT_RESOLUTION).toBe(config.RENDER_SCALE);
  });

  it('main.js 用 CANVAS_W／CANVAS_H 建立遊戲，並在每個場景建立前套用鏡頭倍率', () => {
    const src = readFileSync(fileURLToPath(new URL('../../web/src/main.js', import.meta.url)), 'utf8');
    expect(src).toMatch(/width:\s*CANVAS_W/);
    expect(src).toMatch(/height:\s*CANVAS_H/);
    expect(src).toMatch(/installRenderScale\(/);
  });
});

describe('isIntegerScale：判斷像素圖的實際放大倍率', () => {
  it('整數倍（含浮點誤差）算通過，非整數倍不通過', () => {
    const { isIntegerScale } = render;
    expect(isIntegerScale(2)).toBe(true);
    expect(isIntegerScale(3)).toBe(true);
    expect(isIntegerScale(1.5 * 2)).toBe(true);
    expect(isIntegerScale(0.1 * 3 * 10)).toBe(true); // 2.9999999999999996
    expect(isIntegerScale(-2)).toBe(true); // 左右翻轉
    expect(isIntegerScale(1.5)).toBe(false);
    expect(isIntegerScale(4.5)).toBe(false);
    expect(isIntegerScale(0)).toBe(false);
  });
});

describe('shakeIntensity：鏡頭震動換算（Phaser 的位移＝強度 × 鏡頭寬 × zoom²，畫布 2 倍後會變 4 倍）', () => {
  it('介面鏡頭（寬 720、zoom 2）：換算後的實際位移（邏輯像素）和原本 360 寬、zoom 1 時一樣', () => {
    const { shakeIntensity } = render;
    const { WIDTH, RENDER_SCALE } = config;
    const ui = { width: WIDTH * RENDER_SCALE, zoom: RENDER_SCALE };
    const i = 0.02;
    const j = shakeIntensity(ui, i);
    const logical = (j * ui.width * ui.zoom * ui.zoom) / RENDER_SCALE; // 畫布像素 ÷ 倍率
    expect(logical).toBeCloseTo(i * WIDTH, 6);
    expect(j).toBeCloseTo(i / 4, 9);
  });

  it('web/src 裡沒有直接呼叫 cameras.main.shake（一律經過 shakeCamera 換算）', () => {
    const files = ['ui/promotion-fx.js', 'scenes/BattleScene.js', 'scenes/MapScene.js', 'scenes/UIScene.js'];
    for (const f of files) {
      const src = readFileSync(fileURLToPath(new URL(`../../web/src/${f}`, import.meta.url)), 'utf8');
      expect(src, f).not.toMatch(/cameras\.main\.shake\(/);
    }
  });
});
