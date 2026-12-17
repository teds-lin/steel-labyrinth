// 一次全部結算延遲傷害：積木 settle_delayed（目標身上所有待結算依記下的順序一次結算）。全部用假 id。
import { describe, it, expect } from 'vitest';
import { act, advanceEnemy } from '../../../web/src/core/battle/engine.js';
import { applyBattleEffect, checkBattleEffect } from '../../../web/src/core/battle/effects.js';
import { unit, mkBattle, byUid } from './helpers.js';

const SETTLE = { type: 'settle_delayed' };
const data = {
  skills: [
    { id: 'owe_x', name: '延後', target: 'enemy', effects: [{ type: 'delayed_damage', power: 100, turns: 2 }] },
    { id: 'clear_x', name: '清算', target: 'enemy', effects: [{ type: 'settle_delayed' }, { type: 'debuff', stat: 'def', pct: 20, turns: 2 }, { type: 'damage', fixed: 20 }] },
    { id: 'rest', name: '休息', target: 'self', effects: [{ type: 'heal', amount: 1 }] },
  ],
  enemies: [
    { id: 'boss_x', name: '假首領', stats: { hp: 100, sp: 0, atk: 10, def: 0, spd: 1, will: 0, eva: 0 }, skills: ['clear_x'], ai: [{ skill: 'clear_x' }],
      phases: [{ hp_lte_pct: 50, on_kill: true }, { hp_lte_pct: 80 }] },
  ],
  items: [],
};
const entry = (amount, turns = 2, source = 'p0') => ({ amount, turns, source });
/** p0 正在行動；e0（假首領，生命 100）身上帶著 delayed。 */
const battle = (delayed, over = {}) => mkBattle([
  unit('p0', 'party', { hp: 100, spd: 10, eva: 0 }, { skills: ['owe_x', 'clear_x', 'rest'] }),
  unit('e0', 'enemy', { hp: 100, sp: 0, def: 0, spd: 1 }, { id: 'boss_x', intent: { skill: 'clear_x', target: 'p0' }, ...(delayed ? { delayed: delayed.map((d) => ({ ...d })) } : {}), ...over }),
], { actor: 'p0' });
const clear = (b) => act(b, { type: 'skill', skill: 'clear_x', target: 'e0' }, data);

describe('settle_delayed：寫法', () => {
  it('沒有欄位；on: self 照樣允許；其他欄位不認得', () => {
    expect(checkBattleEffect(SETTLE)).toEqual([]);
    expect(checkBattleEffect({ type: 'settle_delayed', on: 'self' })).toEqual([]);
    expect(checkBattleEffect({ type: 'settle_delayed', turns: 1 })).not.toEqual([]);
  });
});

describe('settle_delayed：一次全部結算', () => {
  it('兩筆不同回合的待結算一次全部結算：照記下的順序、數值不變、delayed 清空；接著固定傷害', () => {
    const r = clear(battle([entry(7, 3), entry(5, 1, 'p9')]));
    const settled = r.log.filter((e) => e.type === 'delayed_settled');
    expect(settled).toEqual([
      { type: 'delayed_settled', uid: 'e0', source: 'p0', amount: 7, hp: 93 },
      { type: 'delayed_settled', uid: 'e0', source: 'p9', amount: 5, hp: 88 },
    ]);
    const iDmg = r.log.findIndex((e) => e.type === 'damage');
    expect(iDmg).toBeGreaterThan(r.log.indexOf(settled[1]));
    expect(r.log[iDmg]).toMatchObject({ target: 'e0', amount: 20, hp: 68 });
    expect(byUid(r.battle, 'e0').delayed).toBeUndefined();
    expect(r.log.some((e) => e.type === 'delayed_hit')).toBe(false);
  });
  it('沒有待結算 → delayed_none，後面的減益與固定傷害照常作用', () => {
    for (const delayed of [undefined, []]) {
      const r = clear(battle(delayed));
      const types = r.log.map((e) => e.type);
      expect(r.log).toContainEqual({ type: 'delayed_none', source: 'p0', target: 'e0' });
      expect(types.indexOf('delayed_none')).toBeLessThan(types.indexOf('debuff'));
      expect(types.indexOf('debuff')).toBeLessThan(types.indexOf('damage'));
      expect(r.log.find((e) => e.type === 'damage')).toMatchObject({ amount: 20, hp: 80 });
    }
  });
  it('第一筆就打倒：先 on_kill 的階段、再倒下；第二筆不結算；後面的固定傷害沒有事件', () => {
    const r = clear(battle([entry(150), entry(5)]));
    const types = r.log.map((e) => e.type);
    expect(r.log.filter((e) => e.type === 'delayed_settled')).toHaveLength(1);
    expect(r.log.filter((e) => e.type === 'phase').map((e) => e.index)).toEqual([0]);
    expect(types.indexOf('phase')).toBeGreaterThan(types.indexOf('delayed_settled'));
    expect(types.indexOf('defeated')).toBeGreaterThan(types.indexOf('phase'));
    expect(types.includes('damage')).toBe(false);
    expect(r.battle.outcome).toBe('victory');
  });
  it('中途跨過不是 on_kill 的門檻：phase 出現在下一筆之前', () => {
    const r = applyBattleEffect(battle([entry(25), entry(5)]), SETTLE, 'p0', 'e0', data);
    const seq = r.log.filter((e) => ['delayed_settled', 'phase'].includes(e.type)).map((e) => (e.type === 'phase' ? `phase${e.index}` : e.amount));
    expect(seq).toEqual([25, 'phase1', 5]);
  });
  it('睡著的目標：結算後仍睡著；接著的固定傷害 × 1.5 並叫醒', () => {
    const b = battle([entry(10)]);
    byUid(b, 'e0').status.sleep = 3;
    const only = applyBattleEffect(b, SETTLE, 'p0', 'e0', data);
    expect(byUid(only.battle, 'e0').status.sleep).toBe(3);
    expect(only.log.some((e) => e.type === 'wake')).toBe(false);
    const r = clear(b);
    const types = r.log.map((e) => e.type);
    expect(r.log.find((e) => e.type === 'delayed_settled').amount).toBe(10);
    expect(r.log.find((e) => e.type === 'damage')).toMatchObject({ amount: 30, sleeping: true });
    expect(types.indexOf('wake')).toBeGreaterThan(types.indexOf('damage'));
  });
  it('沒打倒時結算本身不擲骰', () => {
    const b = battle([entry(10), entry(20)]);
    const r = applyBattleEffect(b, SETTLE, 'p0', 'e0', data);
    expect(r.battle.rng).toEqual(b.rng);
    expect(byUid(r.battle, 'e0').hp).toBe(70);
  });
  it('揭露過的敵人對我方用：結算的傷害不減半（數值在記下時就算好）', () => {
    const b = mkBattle([
      unit('p0', 'party', { hp: 100, spd: 1, eva: 0 }, { delayed: [entry(10, 2, 'e0')] }),
      unit('e0', 'enemy', { hp: 100, sp: 0, spd: 10 }, { id: 'boss_x', intent: { skill: 'clear_x', target: 'p0' }, revealed: true }),
    ], { actor: 'e0' });
    const r = advanceEnemy(b, data);
    expect(r.log.find((e) => e.type === 'delayed_settled')).toMatchObject({ uid: 'p0', amount: 10, hp: 90 });
    expect(r.log.find((e) => e.type === 'damage')).toMatchObject({ amount: 10, foreseen: true }); // 固定傷害照一般規則減半
  });
  it('命中照一般規則：敵人打我方時閃過的目標不結算', () => {
    const b = mkBattle([
      unit('p0', 'party', { hp: 100, spd: 1, eva: 100 }, { delayed: [entry(10, 2, 'e0')] }),
      unit('e0', 'enemy', { hp: 100, sp: 0, spd: 10 }, { id: 'boss_x', intent: { skill: 'clear_x', target: 'p0' } }),
    ], { actor: 'e0' });
    const r = advanceEnemy(b, data);
    expect(r.log.some((e) => e.type === 'miss')).toBe(true);
    expect(r.log.some((e) => e.type === 'delayed_settled' || e.type === 'delayed_none')).toBe(false);
    expect(byUid(r.battle, 'p0').delayed).toEqual([entry(10, 2, 'e0')]);
  });
  it('我方被打倒：倒下（沒有階段）、剩下的不結算', () => {
    const b = mkBattle([
      unit('p0', 'party', { hp: 5, spd: 1, eva: 0 }, { delayed: [entry(10, 2, 'e0'), entry(3, 2, 'e0')] }),
      unit('p1', 'party', { hp: 100, spd: 1, eva: 0 }),
      unit('e0', 'enemy', { hp: 100, sp: 0, spd: 10 }, { id: 'boss_x', intent: { skill: 'clear_x', target: 'p0' } }),
    ], { actor: 'e0' });
    const r = advanceEnemy(b, data);
    expect(r.log.filter((e) => e.type === 'delayed_settled')).toHaveLength(1);
    expect(r.log).toContainEqual({ type: 'defeated', uid: 'p0' });
    expect(r.log.some((e) => e.type === 'phase')).toBe(false);
  });
});
