// 延遲結算的傷害：積木 delayed_damage（施放時算好數值，目標之後的回合開始時結算）。全部用假 id。
import { describe, it, expect } from 'vitest';
import { act } from '../../../web/src/core/battle/engine.js';
import { applyBattleEffect, checkBattleEffect, defeat } from '../../../web/src/core/battle/effects.js';
import { unit, mkBattle, byUid } from './helpers.js';

const data = {
  skills: [
    { id: 'atk', name: '攻擊', target: 'enemy', effects: [{ type: 'damage', fixed: 1 }] },
    { id: 'owe', name: '延後一擊', target: 'enemy', effects: [{ type: 'delayed_damage', power: 100, turns: 2 }] },
    { id: 'owe_all', name: '全體延後', target: 'enemy_all', effects: [{ type: 'delayed_damage', power: 100, turns: 1 }] },
  ],
  enemies: [{ id: 'fogwalker', name: '霧行者', stats: { hp: 50, sp: 0, atk: 10, def: 0, spd: 10, will: 0, eva: 0 }, skills: ['atk'], ai: [{ skill: 'atk' }] }],
  items: [],
};
// p0 的回合；e0 的速度快，之後會連續輪到好幾次
const battle = () => mkBattle([
  unit('p0', 'party', { atk: 20 }, { skills: ['atk', 'owe', 'owe_all'] }),
  unit('e0', 'enemy', { def: 0, spd: 10 }, { intent: { skill: 'atk', target: 'p0' } }),
  unit('e1', 'enemy', { def: 0, spd: 1 }, { intent: { skill: 'atk', target: 'p0' } }),
], { actor: 'p0' });
const put = (b, uid, entries) => { byUid(b, uid).delayed = entries.map((e) => ({ ...e })); return b; };
const turnOf = (b, uid) => { // 讓 uid 成為下一位輪到的人（p0 行動完之後）
  for (const u of b.units) u.ct = 0;
  byUid(b, uid).ct = 99;
  return b;
};

describe('delayed_damage：寫法', () => {
  it('合法與不合法', () => {
    expect(checkBattleEffect({ type: 'delayed_damage', power: 150, turns: 2 })).toEqual([]);
    for (const e of [{ type: 'delayed_damage', power: 150 }, { type: 'delayed_damage', turns: 2 }, { type: 'delayed_damage', power: 0, turns: 2 },
      { type: 'delayed_damage', power: 301, turns: 2 }, { type: 'delayed_damage', power: 100, turns: 0 }, { type: 'delayed_damage', power: 100, turns: 4 },
      { type: 'delayed_damage', power: 100, turns: 1.5 }, { type: 'delayed_damage', power: 100, turns: 2, fixed: 3 }, { type: 'delayed_damage', power: 0.5, turns: 2 }]) {
      expect(checkBattleEffect(e), JSON.stringify(e)).not.toEqual([]);
    }
  });
});

describe('delayed_damage：施放時算好數值、不立刻扣血', () => {
  it('記一筆（數值照傷害公式：atk 20 × 100% − def 0，亂數 0.9～1.1、可能爆擊），送 delayed_set', () => {
    const r = applyBattleEffect(battle(), { type: 'delayed_damage', power: 100, turns: 2 }, 'p0', 'e0', data);
    const e0 = byUid(r.battle, 'e0');
    expect(e0.hp).toBe(50);
    expect(e0.delayed).toHaveLength(1);
    expect(e0.delayed[0]).toMatchObject({ turns: 2, source: 'p0' });
    expect(e0.delayed[0].amount).toBeGreaterThanOrEqual(18);
    expect(e0.delayed[0].amount).toBeLessThanOrEqual(33);
    const ev = r.log.find((e) => e.type === 'delayed_set');
    expect(ev).toMatchObject({ source: 'p0', target: 'e0', amount: e0.delayed[0].amount, turns: 2 });
    expect(ev.crit === true).toBe(ev.amount >= 27); // 爆擊（× 1.5）時事件帶 crit: true：這個亂數序列剛好爆擊
    expect(ev.crit).toBe(true);
    expect(r.log.some((e) => e.type === 'damage')).toBe(false);
  });
  it('不看目標當下的防禦中與睡眠（記下的是那一擊本身）', () => {
    const plain = applyBattleEffect(battle(), { type: 'delayed_damage', power: 100, turns: 2 }, 'p0', 'e0', data);
    const b = battle();
    Object.assign(byUid(b, 'e0').status, { guard: 3, sleep: 3 });
    const r = applyBattleEffect(b, { type: 'delayed_damage', power: 100, turns: 2 }, 'p0', 'e0', data);
    expect(byUid(r.battle, 'e0').delayed[0].amount).toBe(byUid(plain.battle, 'e0').delayed[0].amount); // 同一個亂數序列
    expect(byUid(r.battle, 'e0').status.sleep).toBe(3); // 不會叫醒
  });
  it('每個目標最多 3 筆；滿了送 delayed_full、不記', () => {
    const b = put(battle(), 'e0', [{ amount: 1, turns: 3, source: 'p0' }, { amount: 1, turns: 3, source: 'p0' }, { amount: 1, turns: 3, source: 'p0' }]);
    const r = applyBattleEffect(b, { type: 'delayed_damage', power: 100, turns: 1 }, 'p0', 'e0', data);
    expect(byUid(r.battle, 'e0').delayed).toHaveLength(3);
    expect(r.log).toContainEqual({ type: 'delayed_full', source: 'p0', target: 'e0' });
  });
  it('全體：每個目標各記一筆', () => {
    const r = act(battle(), { type: 'skill', skill: 'owe_all' }, data);
    expect(r.log.filter((e) => e.type === 'delayed_set').map((e) => e.target).sort()).toEqual(['e0', 'e1']);
  });
});

describe('delayed_damage：目標輪到時結算', () => {
  it('turns 2：第 1 次輪到只倒數，第 2 次輪到才扣血（不看防禦中、送 delayed_hit）', () => {
    let b = put(turnOf(battle(), 'e0'), 'e0', [{ amount: 7, turns: 2, source: 'p0' }]);
    byUid(b, 'e0').status.guard = 9;
    let r = act(b, { type: 'skill', skill: 'atk', target: 'e1' }, data); // 輪到 e0（第 1 次）
    expect(byUid(r.battle, 'e0').delayed).toEqual([{ amount: 7, turns: 1, source: 'p0' }]);
    expect(r.log.some((e) => e.type === 'delayed_hit')).toBe(false);
    b = turnOf({ ...r.battle, actor: 'p0', outcome: null }, 'e0');
    r = act(b, { type: 'skill', skill: 'atk', target: 'e1' }, data); // 輪到 e0（第 2 次）
    const hit = r.log.find((e) => e.type === 'delayed_hit');
    expect(hit).toEqual({ type: 'delayed_hit', uid: 'e0', source: 'p0', amount: 7, hp: 43 });
    expect(byUid(r.battle, 'e0').hp).toBe(43);
    expect(byUid(r.battle, 'e0').delayed ?? []).toEqual([]);
  });
  it('睡眠、定身被跳過的回合也會結算；結算不會叫醒睡眠', () => {
    for (const st of ['sleep', 'bind']) {
      const b = put(turnOf(battle(), 'e0'), 'e0', [{ amount: 5, turns: 1, source: 'p0' }]);
      byUid(b, 'e0').status[st] = 9;
      const r = act(b, { type: 'skill', skill: 'atk', target: 'e1' }, data);
      expect(r.log.find((e) => e.type === 'delayed_hit')?.amount, st).toBe(5);
      if (st === 'sleep') {
        expect(byUid(r.battle, 'e0').status.sleep).toBeGreaterThan(0);
        expect(r.log.some((e) => e.type === 'wake')).toBe(false);
      }
    }
  });
  it('多筆依序結算；施放者倒下照樣結算', () => {
    const b = put(turnOf(battle(), 'e0'), 'e0', [{ amount: 3, turns: 1, source: 'p0' }, { amount: 4, turns: 1, source: 'p9' }, { amount: 9, turns: 2, source: 'p0' }]);
    const r = act(b, { type: 'skill', skill: 'atk', target: 'e1' }, data);
    expect(r.log.filter((e) => e.type === 'delayed_hit').map((e) => e.amount)).toEqual([3, 4]);
    expect(byUid(r.battle, 'e0').delayed).toEqual([{ amount: 9, turns: 1, source: 'p0' }]);
  });
  it('結算打倒敵人：倒下、清掉還沒結算的部分；全部倒下就勝利', () => {
    let b = put(turnOf(battle(), 'e0'), 'e0', [{ amount: 99, turns: 1, source: 'p0' }, { amount: 5, turns: 1, source: 'p0' }]);
    byUid(b, 'e1').alive = false; byUid(b, 'e1').hp = 0;
    const r = act(b, { type: 'skill', skill: 'atk', target: 'e0' }, data);
    expect(r.log.filter((e) => e.type === 'delayed_hit')).toHaveLength(1);
    expect(r.log).toContainEqual({ type: 'defeated', uid: 'e0' });
    expect(byUid(r.battle, 'e0').delayed ?? []).toEqual([]);
    expect(r.battle.outcome).toBe('victory');
  });
  it('defeat() 清掉待結算', () => {
    const b = put(battle(), 'e0', [{ amount: 5, turns: 2, source: 'p0' }]);
    defeat(b, byUid(b, 'e0'), data, []);
    expect(byUid(b, 'e0').delayed ?? []).toEqual([]);
  });
});

describe('delayed_damage：打倒時的階段（比照噩夢）', () => {
  const pdata = {
    ...data,
    enemies: [{ id: 'boss_x', name: '假首領', stats: { hp: 50, sp: 0, atk: 10, def: 0, spd: 10, will: 0, eva: 0 }, skills: ['atk'], ai: [{ skill: 'atk' }],
      phases: [{ hp_lte_pct: 50, on_kill: true }, { hp_lte_pct: 80 }] }],
  };
  it('結算跨過門檻：沒倒時照常進入階段；打倒時觸發 on_kill 階段再倒下', () => {
    const mk = (amount) => {
      const b = mkBattle([
        unit('p0', 'party', { atk: 20 }, { skills: ['atk'] }),
        unit('e0', 'enemy', { hp: 50, def: 0, spd: 10 }, { id: 'boss_x', intent: { skill: 'atk', target: 'p0' }, delayed: [{ amount, turns: 1, source: 'p0' }] }),
      ], { actor: 'p0' });
      return turnOf(b, 'e0');
    };
    const hurt = act(mk(15), { type: 'skill', skill: 'atk', target: 'e0' }, pdata);
    expect(hurt.log.filter((e) => e.type === 'phase').map((e) => e.index)).toEqual([1]); // 70% ≤ 80%
    const kill = act(mk(99), { type: 'skill', skill: 'atk', target: 'e0' }, pdata);
    const i = (pred) => kill.log.findIndex(pred);
    expect(i((e) => e.type === 'delayed_hit')).toBeGreaterThanOrEqual(0);
    expect(i((e) => e.type === 'phase' && e.index === 0)).toBeGreaterThan(i((e) => e.type === 'delayed_hit'));
    expect(i((e) => e.type === 'defeated' && e.uid === 'e0')).toBeGreaterThan(i((e) => e.type === 'phase' && e.index === 0));
  });
});
