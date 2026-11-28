// M7 對話頭像：講者 → 頭像 id、貼圖 key、顯示位置（畫布上必須是整數倍）。
import { describe, it, expect, beforeAll } from 'vitest';

let P;
beforeAll(async () => {
  globalThis.window ??= { location: { search: '', hostname: 'localhost' }, devicePixelRatio: 1 };
  P = await import('../../web/src/ui/portraits.js');
});

describe('portraitIdFor', () => {
  const list = [{ id: 'hero', speakers: ['{name}'] }, { id: 'marlo', speakers: ['馬洛', '戴帽子的男人'] }];
  it('依原始講者對應；旁白、沒有頭像的講者、資料缺漏回 null', () => {
    const idx = P.indexPortraits(list);
    expect(P.portraitIdFor('{name}', idx)).toBe('hero');
    expect(P.portraitIdFor('戴帽子的男人', idx)).toBe('marlo');
    expect(P.portraitIdFor(null, idx)).toBeNull();
    expect(P.portraitIdFor('路人', idx)).toBeNull();
    expect(P.portraitIdFor('馬洛', P.indexPortraits(undefined))).toBeNull();
  });
});

describe('版面', () => {
  it('頭像 96×96，在 UI 鏡頭（2 倍）下是整數倍；靠對話框右側、站在框上', () => {
    const { RENDER_SCALE } = P;
    expect(P.PORTRAIT_SIZE).toBe(96);
    expect(Number.isInteger(P.PORTRAIT_SCALE * RENDER_SCALE)).toBe(true);
    const box = { x: 8, y: 462, w: 344, h: 170 };
    const pos = P.portraitPosition(box);
    const size = P.PORTRAIT_SIZE * P.PORTRAIT_SCALE;
    expect(pos.x + size).toBeLessThanOrEqual(box.x + box.w); // 不超出對話框右緣
    expect(pos.x).toBeGreaterThan(box.x + box.w / 2); // 在右半邊，不擋名牌
    expect(pos.y + size).toBeGreaterThan(box.y); // 底部被對話框的邊蓋住一點（像站在框後面）
    expect(pos.y + size).toBeLessThan(box.y + 20); // 但不擋到第一行字
    expect(Number.isInteger(pos.x * RENDER_SCALE) && Number.isInteger(pos.y * RENDER_SCALE)).toBe(true);
  });
});
