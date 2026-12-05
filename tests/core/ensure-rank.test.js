// 防禦性補階：效果 ensure_rank（保留 learned，只把最後一段的階位補到目標；只升不降；清空共鳴）。全部用假 id。
import { describe, it, expect } from 'vitest';
import { applyEffect, checkEffect } from '../../web/src/core/effects.js';
import { serialize, deserialize, sanitizeLoadedState } from '../../web/src/core/save.js';
import { newGame } from '../../web/src/core/state.js';

const data = { items: [], lineages: [
  { id: 'trace', source: 'src_a', ranks: [9, 8, 7, 6, 5].map((rank) => ({ rank, name: `t${rank}` })) },
  { id: 'dream', source: 'src_a', ranks: [9, 8, 7, 6, 5].map((rank) => ({ rank, name: `d${rank}` })) },
  { id: 'short', ranks: [9, 8, 7, 6].map((rank) => ({ rank, name: `s${rank}` })) },
  { id: 'gap', ranks: [9, 8, 7, 5].map((rank) => ({ rank, name: `g${rank}` })) }, // 缺階 6（資料錯誤；validate 另外擋）
] };
const st = (lineage, extra = {}) => ({ lineage, resonance: { ev: 3 }, promotions: [], flags: {}, items: {}, ...extra });

describe('ensure_rank：寫法', () => {
  it('合法：1～9 的整數；其他不合法', () => {
    expect(checkEffect({ ensure_rank: 5 })).toEqual([]);
    for (const v of [0, 10, 5.5, '5', true, null]) expect(checkEffect({ ensure_rank: v }), JSON.stringify(v)).not.toEqual([]);
  });
});

describe('ensure_rank：執行', () => {
  it('階 6 的存檔補到 5：learned 只改最後一段、清空共鳴、不補晉升紀錄', () => {
    const s = applyEffect({ ensure_rank: 5 }, st({ id: 'trace', rank: 6, learned: [{ id: 'trace', from: 9, to: 6 }] }), data);
    expect(s.lineage).toEqual({ id: 'trace', rank: 5, learned: [{ id: 'trace', from: 9, to: 5 }] });
    expect(s.resonance).toEqual({});
    expect(s.promotions).toEqual([]);
  });
  it('交織過的階 6 存檔：前面的段保留', () => {
    const s = applyEffect({ ensure_rank: 5 }, st({ id: 'dream', rank: 6, learned: [{ id: 'trace', from: 9, to: 7 }, { id: 'dream', from: 6, to: 6 }] }), data);
    expect(s.lineage).toEqual({ id: 'dream', rank: 5, learned: [{ id: 'trace', from: 9, to: 7 }, { id: 'dream', from: 6, to: 5 }] });
  });
  it('階 7 的存檔也補到 5', () => {
    const s = applyEffect({ ensure_rank: 5 }, st({ id: 'trace', rank: 7, learned: [{ id: 'trace', from: 9, to: 7 }] }), data);
    expect(s.lineage.rank).toBe(5);
  });
  it('已經是階 5（或更強）：什麼都不變（共鳴也不清）', () => {
    const before = st({ id: 'trace', rank: 5, learned: [{ id: 'trace', from: 9, to: 5 }] });
    const s = applyEffect({ ensure_rank: 5 }, before, data);
    expect(s.lineage).toEqual(before.lineage);
    expect(s.resonance).toEqual({ ev: 3 });
  });
  it('沒有譜系：什麼都不變', () => {
    expect(applyEffect({ ensure_rank: 5 }, st(null), data).lineage).toBe(null);
  });
  it('目前的譜系沒有目標階位：丟錯（validate 會先擋）', () => {
    expect(() => applyEffect({ ensure_rank: 5 }, st({ id: 'short', rank: 6, learned: [{ id: 'short', from: 9, to: 6 }] }), data)).toThrow();
  });
  it('補階後的存檔讀得回來（完整的讀檔檢查：每一段範圍內的每一階都開放、交織的各段同一源流）', () => {
    const d = { ...data, tiles: [{ id: 'floor', solid: false }], maps: [{ id: 'm', tiles: ['..'], legend: { '.': 'floor' }, spawns: [{ id: 'default', x: 0, y: 0, dir: 'down' }] }] };
    const g = newGame({ name: '測試', manifest: { start: { map: 'm', spawn: 'default' } }, maps: d.maps });
    for (const lineage of [
      { id: 'trace', rank: 6, learned: [{ id: 'trace', from: 9, to: 6 }] },
      { id: 'trace', rank: 7, learned: [{ id: 'trace', from: 9, to: 7 }] },
      { id: 'dream', rank: 6, learned: [{ id: 'trace', from: 9, to: 7 }, { id: 'dream', from: 6, to: 6 }] },
      { id: 'trace', rank: 6 }, // 舊存檔：沒有 learned
    ]) {
      const s = applyEffect({ ensure_rank: 5 }, { ...g, lineage, resonance: { ev: 3 } }, d);
      expect(deserialize(serialize(s)).lineage).toEqual(s.lineage);
      const r = sanitizeLoadedState(deserialize(serialize(s)), d);
      expect(r.ok, JSON.stringify(lineage)).toBe(true);
      expect(r.state.lineage).toEqual(s.lineage);
    }
  });
  it('沒有遊戲資料時丟錯（比照 begin_part；要靠譜系定義檢查階位）', () => {
    expect(() => applyEffect({ ensure_rank: 5 }, st({ id: 'trace', rank: 6, learned: [{ id: 'trace', from: 9, to: 6 }] }))).toThrow(/遊戲資料/);
  });
  it('最後一段補上去的範圍裡缺任何一階：丟錯（不建出讀不回來的存檔）', () => {
    expect(() => applyEffect({ ensure_rank: 5 }, st({ id: 'gap', rank: 7, learned: [{ id: 'gap', from: 9, to: 7 }] }), data)).toThrow(/階位 6/);
  });
});
