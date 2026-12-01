// 讀檔警告（core/save.js 的 warning code）都要有給玩家看的提示，不會落到通用訊息。
import { describe, it, expect } from 'vitest';
import { readFileSync } from 'node:fs';
import { loadNotice } from '../../web/src/adapters.js';

const GENERIC = '存檔有部分內容異常，已自動修正';

describe('讀檔警告的提示文字', () => {
  const codes = [...new Set([...readFileSync(new URL('../../web/src/core/save.js', import.meta.url), 'utf8').matchAll(/warning\('([a-z_]+)'/g)].map((m) => m[1]))];
  it('save.js 有發出警告', () => {
    expect(codes.length).toBeGreaterThan(5);
  });
  it.each(codes)('%s 有專屬的提示', (code) => {
    const text = loadNotice([{ code, message: 'x' }]);
    expect(text).toBeTruthy();
    expect(text).not.toContain(GENERIC);
  });
});
