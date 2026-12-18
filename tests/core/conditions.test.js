import { describe, it, expect } from 'vitest';
import { evalCondition, checkCondition } from '../../web/src/core/conditions.js';

const st = (over = {}) => ({
  flags: { door_open: true }, items: { attic_key: 1 }, echo: { charges: 2 },
  lineage: { id: 'trace', rank: 9 }, ...over,
});

describe('evalCondition', () => {
  it('flag／not_flag', () => {
    expect(evalCondition({ flag: 'door_open' }, st())).toBe(true);
    expect(evalCondition({ flag: 'nope' }, st())).toBe(false);
    expect(evalCondition({ not_flag: 'nope' }, st())).toBe(true);
    expect(evalCondition({ not_flag: 'door_open' }, st())).toBe(false);
  });
  it('旗標值 false 視為不成立', () => {
    expect(evalCondition({ flag: 'x' }, st({ flags: { x: false } }))).toBe(false);
  });
  it('item：持有數量 > 0', () => {
    expect(evalCondition({ item: 'attic_key' }, st())).toBe(true);
    expect(evalCondition({ item: 'other' }, st())).toBe(false);
    expect(evalCondition({ item: 'attic_key' }, st({ items: { attic_key: 0 } }))).toBe(false);
  });
  it('echo_gte', () => {
    expect(evalCondition({ echo_gte: 2 }, st())).toBe(true);
    expect(evalCondition({ echo_gte: 3 }, st())).toBe(false);
    expect(evalCondition({ echo_gte: 0 }, st({ echo: { charges: 0 } }))).toBe(true);
  });
  it('lineage 與 rank_lte（沒有譜系時一律不成立）', () => {
    expect(evalCondition({ lineage: 'trace' }, st())).toBe(true);
    expect(evalCondition({ lineage: 'other' }, st())).toBe(false);
    expect(evalCondition({ rank_lte: 9 }, st())).toBe(true);
    expect(evalCondition({ rank_lte: 8 }, st())).toBe(false);
    expect(evalCondition({ lineage: 'trace' }, st({ lineage: null }))).toBe(false);
    expect(evalCondition({ rank_lte: 99 }, st({ lineage: null }))).toBe(false);
  });
  it('all／any／not 組合，空 all 為真、空 any 為假', () => {
    expect(evalCondition({ all: [{ flag: 'door_open' }, { item: 'attic_key' }] }, st())).toBe(true);
    expect(evalCondition({ all: [{ flag: 'door_open' }, { item: 'x' }] }, st())).toBe(false);
    expect(evalCondition({ any: [{ flag: 'x' }, { item: 'attic_key' }] }, st())).toBe(true);
    expect(evalCondition({ not: { flag: 'door_open' } }, st())).toBe(false);
    expect(evalCondition({ all: [] }, st())).toBe(true);
    expect(evalCondition({ any: [] }, st())).toBe(false);
  });
  it('未知寫法一律丟錯，不可當成成立', () => {
    expect(() => evalCondition({ flagg: 'x' }, st())).toThrow(/未知的條件/);
    expect(() => evalCondition({}, st())).toThrow();
    expect(() => evalCondition(null, st())).toThrow();
    expect(() => evalCondition('flag', st())).toThrow();
    expect(() => evalCondition({ flag: 'a', item: 'b' }, st())).toThrow(/一個/);
    expect(() => evalCondition({ echo_gte: '1' }, st())).toThrow();
    expect(() => evalCondition({ all: {} }, st())).toThrow();
    expect(() => evalCondition({ any: [{ bogus: 1 }] }, st())).toThrow();
  });
  it('巢狀內的未知寫法即使短路也要丟錯', () => {
    expect(() => evalCondition({ any: [{ flag: 'door_open' }, { bogus: 1 }] }, st())).toThrow();
  });
});

describe('checkCondition（靜態檢查，給 validate 用）', () => {
  it('合法寫法回傳空陣列', () => {
    expect(checkCondition({ all: [{ flag: 'a' }, { not: { item: 'b' } }, { rank_lte: 8 }] })).toEqual([]);
  });
  it('不合法寫法回傳錯誤訊息', () => {
    expect(checkCondition({ bogus: 1 }).length).toBe(1);
    expect(checkCondition({ flag: '' }).length).toBe(1);
    expect(checkCondition({ not: [] }).length).toBe(1);
    expect(checkCondition({ any: [{ flag: 'a' }, { x: 1 }] }).length).toBe(1);
  });
});

describe('原型鍵不可繞過檢查', () => {
  const protoKeys = ['{"toString":"x"}', '{"constructor":"x"}', '{"__proto__":"x"}', '{"hasOwnProperty":"x"}', '{"valueOf":1}'];
  it('checkCondition 回報未知寫法；evalCondition 丟錯', () => {
    for (const j of protoKeys) {
      const c = JSON.parse(j);
      const errs = checkCondition(c);
      expect(errs.length, j).toBe(1);
      expect(errs[0], j).toMatch(/未知的條件寫法/);
      expect(() => evalCondition(c, st()), j).toThrow(/未知的條件/);
    }
  });
  it('巢狀也一樣', () => {
    expect(() => evalCondition({ any: [{ flag: 'door_open' }, JSON.parse('{"constructor":1}')] }, st())).toThrow();
  });
  it('flag／item 名稱是原型鍵時，求值不吃原型屬性', () => {
    expect(evalCondition({ item: 'constructor' }, st())).toBe(false);
    expect(evalCondition({ flag: 'constructor' }, st())).toBe(false);
  });
});

// ───────────── M2：隊伍與子彈條件 ─────────────
describe('M2 條件：in_party／ammo_gte', () => {
  const st = (over = {}) => ({ flags: {}, items: {}, party: [{ id: 'hero', hp: null, sp: null }, { id: 'ada', hp: 1, sp: 1 }], ammo: 2, ...over });
  it('in_party：隊伍裡有該角色', () => {
    expect(evalCondition({ in_party: 'ada' }, st())).toBe(true);
    expect(evalCondition({ in_party: 'herb' }, st())).toBe(false);
    expect(evalCondition({ in_party: 'ada' }, st({ party: undefined }))).toBe(false);
  });
  it('ammo_gte：子彈 ≥ n（沒有 ammo 欄位視為 0）', () => {
    expect(evalCondition({ ammo_gte: 2 }, st())).toBe(true);
    expect(evalCondition({ ammo_gte: 3 }, st())).toBe(false);
    expect(evalCondition({ ammo_gte: 0 }, st({ ammo: undefined }))).toBe(true);
  });
  it('寫法不合法丟錯', () => {
    expect(checkCondition({ in_party: '' }).length).toBe(1);
    expect(checkCondition({ ammo_gte: '1' }).length).toBe(1);
    expect(() => evalCondition({ in_party: 3 }, st())).toThrow();
  });
});

// ───────────── 起始譜系與學過的譜系 ─────────────
describe('條件 lineage_start／lineage_learned', () => {
  const lin = (id, rank, learned) => ({ flags: {}, items: {}, lineage: learned === undefined ? { id, rank } : { id, rank, learned } });
  const DREAM_TRACE_ABACUS = lin('abacus', 3, [{ id: 'dream', from: 9, to: 7 }, { id: 'trace', from: 6, to: 4 }, { id: 'abacus', from: 3, to: 3 }]);
  it('lineage_start 讀 learned 的第一段', () => {
    expect(evalCondition({ lineage_start: 'dream' }, DREAM_TRACE_ABACUS)).toBe(true);
    expect(evalCondition({ lineage_start: 'trace' }, DREAM_TRACE_ABACUS)).toBe(false);
    expect(evalCondition({ lineage_start: 'abacus' }, DREAM_TRACE_ABACUS)).toBe(false);
    expect(evalCondition({ lineage_start: 'trace' }, lin('trace', 7, [{ id: 'trace', from: 9, to: 7 }]))).toBe(true);
  });
  it('lineage_learned：learned 的任何一段（目前、起點、中間都算）', () => {
    for (const id of ['dream', 'trace', 'abacus']) expect(evalCondition({ lineage_learned: id }, DREAM_TRACE_ABACUS), id).toBe(true);
    expect(evalCondition({ lineage_learned: 'forge' }, DREAM_TRACE_ABACUS)).toBe(false);
  });
  it('沒有 learned 的舊狀態：當成只走過目前譜系', () => {
    expect(evalCondition({ lineage_start: 'trace' }, lin('trace', 8))).toBe(true);
    expect(evalCondition({ lineage_learned: 'trace' }, lin('trace', 8))).toBe(true);
    expect(evalCondition({ lineage_start: 'dream' }, lin('trace', 8))).toBe(false);
    expect(evalCondition({ lineage_learned: 'dream' }, lin('trace', 8))).toBe(false);
  });
  it('lineage 是 null、learned 是 null 時都不成立', () => {
    for (const k of ['lineage_start', 'lineage_learned']) {
      expect(evalCondition({ [k]: 'trace' }, { flags: {}, lineage: null }), k).toBe(false);
      expect(evalCondition({ [k]: 'trace' }, { flags: {} }), k).toBe(false);
      expect(evalCondition({ [k]: 'trace' }, lin('trace', 9, null)), k).toBe(false);
      expect(evalCondition({ not: { [k]: 'trace' } }, { flags: {}, lineage: null }), k).toBe(true);
    }
  });
  it('可以和其他條件組合；寫法不合法時丟錯', () => {
    expect(evalCondition({ all: [{ lineage_start: 'dream' }, { lineage: 'abacus' }, { not: { lineage_learned: 'forge' } }] }, DREAM_TRACE_ABACUS)).toBe(true);
    expect(checkCondition({ lineage_start: 'trace' })).toEqual([]);
    expect(checkCondition({ lineage_learned: 'trace' })).toEqual([]);
    for (const bad of [{ lineage_start: '' }, { lineage_start: 3 }, { lineage_learned: null }, { lineage_learned: ['trace'] }]) {
      expect(checkCondition(bad).length, JSON.stringify(bad)).toBe(1);
      expect(() => evalCondition(bad, DREAM_TRACE_ABACUS)).toThrow();
    }
  });
  it('讀痕者起點交織出去：起點仍是讀痕者、學過讀痕者', () => {
    const s = lin('dream', 6, [{ id: 'trace', from: 9, to: 7 }, { id: 'dream', from: 6, to: 6 }]);
    expect(evalCondition({ lineage_start: 'trace' }, s)).toBe(true);
    expect(evalCondition({ lineage_learned: 'trace' }, s)).toBe(true);
    expect(evalCondition({ lineage: 'trace' }, s)).toBe(false);
  });
});
