// M7 對話頭像：portraits.json 的形狀檢查（圖檔本身在 build-data 檢查）。
import { describe, it, expect } from 'vitest';
import { validateBundle } from '../../web/src/core/validate.js';

const base = () => ({
  manifest: { chapters: ['prologue'], start: { map: 'a', spawn: 's' }, files: { maps: ['a'], story: ['p'], lineages: [] } },
  tiles: [{ id: 'floor', solid: false }], items: [], lineages: [],
  maps: [{ id: 'a', name: 'A', tiles: ['.'], legend: { '.': 'floor' }, spawns: [{ id: 's', x: 0, y: 0 }], objects: [], exits: [], triggers: [] }],
  story: [{ id: 'p', dialogues: [] }],
});
const portraitErrors = (portraits) => validateBundle({ ...base(), portraits }).filter((e) => e.includes('portraits'));

describe('portraits.json', () => {
  it('沒有或合法時沒有錯誤', () => {
    expect(portraitErrors(undefined)).toEqual([]);
    expect(portraitErrors([{ id: 'hero', speakers: ['{name}'] }, { id: 'marlo', speakers: ['馬洛'] }])).toEqual([]);
  });
  it('id 重複、speakers 不是非空字串陣列、同一個講者對到兩張、id 不是安全的檔名', () => {
    expect(portraitErrors([{ id: 'a', speakers: ['甲'] }, { id: 'a', speakers: ['乙'] }]).join()).toMatch(/a/);
    expect(portraitErrors([{ id: 'a', speakers: [] }]).join()).toMatch(/speakers/);
    expect(portraitErrors([{ id: 'a', speakers: ['甲'] }, { id: 'b', speakers: ['甲'] }]).join()).toMatch(/甲/);
    expect(portraitErrors([{ id: '../x', speakers: ['甲'] }]).join()).toMatch(/\.\.\/x/);
  });
});
