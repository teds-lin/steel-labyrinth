// 持續傷害：積木 dot（灼燒、中毒共用，kind 區分）。施放時算好每回合的量，目標之後每次輪到時扣。全部用假 id 與假名稱。
import { describe, it, expect } from 'vitest';
import { act, advanceEnemy } from '../../../web/src/core/battle/engine.js';
import { applyBattleEffect, checkBattleEffect, defeat, DOT_KINDS, DOT_TURNS_MAX, dotAmount } from '../../../web/src/core/battle/effects.js';
import { unit, mkBattle, byUid } from './helpers.js';

const data = {
  skills: [
    { id: 'atk', name: '攻擊', target: 'enemy', effects: [{ type: 'damage', fixed: 1 }] },
    { id: 'singe', name: '假燙', target: 'enemy', effects: [{ type: 'damage', fixed: 1 }, { type: 'dot', kind: 'burn', power: 50, turns: 3 }] },
    { id: 'smear_all', name: '假毒雨', target: 'enemy_all', effects: [{ type: 'dot', kind: 'poison', power: 30, turns: 2 }] },
    { id: 'rand_hit', name: '亂數一擊', target: 'enemy', effects: [{ type: 'damage', power: 100 }] },
    { id: 'rand_singe', name: '亂數燙', target: 'enemy', effects: [{ type: 'damage', power: 100 }, { type: 'dot', kind: 'burn', power: 50, turns: 3 }] },
    { id: 'venom', name: '假毒牙', target: 'enemy', effects: [{ type: 'dot', kind: 'poison', power: 40, turns: 2 }] },
  ],
  enemies: [
    { id: 'fogwalker', name: '霧行者', stats: { hp: 50, sp: 0, atk: 10, def: 0, spd: 10, will: 0, eva: 0 }, skills: ['atk'], ai: [{ skill: 'atk' }] },
    { id: 'viper_x', name: '假毒蛇', stats: { hp: 50, sp: 0, atk: 10, def: 0, spd: 10, will: 0, eva: 0 }, skills: ['venom'], ai: [{ skill: 'venom' }] },
  ],
  items: [],
};
// p0 的回合；e0 的速度快，之後會連續輪到好幾次
const battle = () => mkBattle([
  unit('p0', 'party', { atk: 20 }, { skills: ['atk', 'singe', 'smear_all', 'rand_hit', 'rand_singe'] }),
  unit('e0', 'enemy', { def: 30, spd: 10 }, { intent: { skill: 'atk', target: 'p0' } }),
  unit('e1', 'enemy', { def: 0, spd: 1 }, { intent: { skill: 'atk', target: 'p0' } }),
], { actor: 'p0' });
const turnOf = (b, uid) => { // 讓 uid 成為下一位輪到的人（p0 行動完之後）
  for (const u of b.units) u.ct = 0;
  byUid(b, uid).ct = 99;
  return b;
};
const again = (r, uid) => turnOf({ ...r.battle, actor: 'p0', outcome: null }, uid);
const BURN = { type: 'dot', kind: 'burn', power: 50, turns: 3 };

describe('dot：寫法', () => {
  it('種類只有灼燒、中毒；回合上限', () => {
    expect(DOT_KINDS).toEqual(['burn', 'poison']);
    expect(DOT_TURNS_MAX).toBe(5);
  });
  it('合法與不合法', () => {
    expect(checkBattleEffect(BURN)).toEqual([]);
    expect(checkBattleEffect({ type: 'dot', kind: 'poison', power: 1, turns: 5 })).toEqual([]);
    expect(checkBattleEffect({ type: 'dot', kind: 'poison', power: 100, turns: 1, on: 'self' })).toEqual([]);
    for (const e of [{ type: 'dot', kind: 'burn', power: 50 }, { type: 'dot', kind: 'burn', turns: 2 }, { type: 'dot', power: 50, turns: 2 },
      { type: 'dot', kind: 'frost', power: 50, turns: 2 }, { type: 'dot', kind: 'burn', power: 0, turns: 2 }, { type: 'dot', kind: 'burn', power: 101, turns: 2 },
      { type: 'dot', kind: 'burn', power: 50, turns: 0 }, { type: 'dot', kind: 'burn', power: 50, turns: 6 }, { type: 'dot', kind: 'burn', power: 50, turns: 1.5 },
      { type: 'dot', kind: 'burn', power: 50, turns: 2, ignore_def: true }]) {
      expect(checkBattleEffect(e), JSON.stringify(e)).not.toEqual([]);
    }
  });
  it('status 積木不接受 burn／poison（持續傷害只能用 dot 施加）；cure 可以解除', () => {
    expect(checkBattleEffect({ type: 'status', status: 'burn', turns: 2 })).not.toEqual([]);
    expect(checkBattleEffect({ type: 'cure', status: 'burn' })).toEqual([]);
    expect(checkBattleEffect({ type: 'cure', status: 'poison' })).toEqual([]);
  });
});

describe('dot：施加（完全確定，不取亂數）', () => {
  it('每回合的量＝施放者 atk（含增益）× power ÷ 100，不看防禦，round，最少 1', () => {
    expect(dotAmount(20, 50)).toBe(10);
    expect(dotAmount(7, 30)).toBe(2); // 2.1
    expect(dotAmount(5, 10)).toBe(1); // 0.5 → round 1（最少 1）
    expect(dotAmount(0, 50)).toBe(1);
    const b = battle();
    byUid(b, 'p0').mods['buff:atk'] = { pct: 50, turns: 2 };
    const r = applyBattleEffect(b, BURN, 'p0', 'e0', data);
    expect(byUid(r.battle, 'e0').dot).toEqual({ burn: { amount: 15, turns: 3 } }); // 30 × 50%，e0 的 def 30 不扣
    expect(r.log).toEqual([{ type: 'dot', source: 'p0', target: 'e0', kind: 'burn', amount: 15, turns: 3 }]);
    expect(byUid(r.battle, 'e0').hp).toBe(50); // 施加時不扣血
  });
  it('不取亂數：施加前後亂數狀態相同', () => {
    const b = battle();
    const r = applyBattleEffect(b, BURN, 'p0', 'e0', data);
    expect(r.battle.rng).toEqual(b.rng);
  });
  it('灼燒和中毒可以同時存在', () => {
    let r = applyBattleEffect(battle(), BURN, 'p0', 'e0', data);
    r = applyBattleEffect(r.battle, { type: 'dot', kind: 'poison', power: 20, turns: 2 }, 'p0', 'e0', data);
    expect(byUid(r.battle, 'e0').dot).toEqual({ burn: { amount: 10, turns: 3 }, poison: { amount: 4, turns: 2 } });
  });
  it('同一種不疊加：再施加時刷新回合數（量一樣大時取回合較長的那一筆）', () => {
    const b = battle();
    byUid(b, 'e0').dot = { burn: { amount: 10, turns: 1 } };
    const r = applyBattleEffect(b, BURN, 'p0', 'e0', data);
    expect(byUid(r.battle, 'e0').dot).toEqual({ burn: { amount: 10, turns: 3 } });
    expect(r.log[0]).toEqual({ type: 'dot', source: 'p0', target: 'e0', kind: 'burn', amount: 10, turns: 3 });
  });
  it('同量、同回合：用新的那一筆，不帶 kept（同增減益：一樣大時回合取較長，相同時算新的）', () => {
    const b = battle();
    byUid(b, 'e0').dot = { burn: { amount: 10, turns: 3 } };
    const r = applyBattleEffect(b, BURN, 'p0', 'e0', data);
    expect(r.log).toEqual([{ type: 'dot', source: 'p0', target: 'e0', kind: 'burn', amount: 10, turns: 3 }]);
  });
  it('整筆擇一（同增減益）：每回合的量較大的留下；身上那一筆比較強時不變、事件帶 kept', () => {
    const b = battle();
    byUid(b, 'e0').dot = { burn: { amount: 12, turns: 1 } };
    const r = applyBattleEffect(b, BURN, 'p0', 'e0', data);
    expect(byUid(r.battle, 'e0').dot).toEqual({ burn: { amount: 12, turns: 1 } });
    expect(r.log[0]).toEqual({ type: 'dot', source: 'p0', target: 'e0', kind: 'burn', amount: 12, turns: 1, kept: true });
    const b2 = battle();
    byUid(b2, 'e0').dot = { burn: { amount: 10, turns: 3 } };
    expect(applyBattleEffect(b2, { ...BURN, turns: 2 }, 'p0', 'e0', data).log[0]).toMatchObject({ amount: 10, turns: 3, kept: true }); // 一樣大、身上的回合較長
    const b3 = battle();
    byUid(b3, 'e0').dot = { burn: { amount: 4, turns: 5 } };
    expect(byUid(applyBattleEffect(b3, BURN, 'p0', 'e0', data).battle, 'e0').dot.burn).toEqual({ amount: 10, turns: 3 }); // 新的比較強：整筆換掉
  });
  // 防退化用：dot 目前沒有任何路徑會讀 status_turns_max（只有 status 積木會），這條擋的是將來有人把 dot 改成走 status 的路
  it('Boss 不免疫：敵人的 status_turns_max 不影響持續傷害', () => {
    const d = { ...data, enemies: [{ ...data.enemies[0], status_turns_max: { sleep: 0, bind: 0, silence: 0 } }] };
    const r = applyBattleEffect(battle(), BURN, 'p0', 'e0', d);
    expect(byUid(r.battle, 'e0').dot.burn.turns).toBe(3);
  });
  it('敵我雙方都能用：敵人對我方施加', () => {
    const r = applyBattleEffect(battle(), { type: 'dot', kind: 'poison', power: 30, turns: 2 }, 'e0', 'p0', data);
    expect(byUid(r.battle, 'p0').dot).toEqual({ poison: { amount: 3, turns: 2 } });
  });
  it('敵人經過 advanceEnemy 施放：命中照一般規則（被閃避就不會中）；被預兆揭露的施放者，量不減半', () => {
    const mk = (eva, revealed) => mkBattle([
      unit('p0', 'party', { eva }, { skills: ['atk'] }),
      unit('e0', 'enemy', { atk: 10 }, { id: 'viper_x', intent: { skill: 'venom', target: 'p0' }, revealed }),
    ], { actor: 'e0' });
    const hit = advanceEnemy(mk(0, false), data);
    expect(hit.log.find((e) => e.type === 'dot')).toEqual({ type: 'dot', source: 'e0', target: 'p0', kind: 'poison', amount: 4, turns: 2 });
    expect(byUid(hit.battle, 'p0').dot?.poison).toBeTruthy(); // 接著輪到 p0，已經先扣了一次
    const miss = advanceEnemy(mk(100, false), data);
    expect(miss.log).toContainEqual({ type: 'miss', source: 'e0', target: 'p0' });
    expect(byUid(miss.battle, 'p0').dot).toBeUndefined();
    expect(miss.log.some((e) => e.type === 'dot')).toBe(false);
    const foreseen = advanceEnemy(mk(0, true), data);
    expect(foreseen.log.find((e) => e.type === 'dot')).toEqual({ type: 'dot', source: 'e0', target: 'p0', kind: 'poison', amount: dotAmount(10, 40), turns: 2 });
  });
  it('倒下的目標不受影響；defeat() 清掉持續傷害', () => {
    const b = battle();
    byUid(b, 'e0').dot = { burn: { amount: 5, turns: 2 } };
    defeat(b, byUid(b, 'e0'), data, []);
    expect(byUid(b, 'e0').dot).toBeUndefined();
    const r = applyBattleEffect(b, BURN, 'p0', 'e0', data);
    expect(r.log).toEqual([]);
  });
  it('全體：每個目標各一筆；閃避照一般命中規則（我方施放必中）', () => {
    const r = act(battle(), { type: 'skill', skill: 'smear_all' }, data);
    expect(r.log.filter((e) => e.type === 'dot').map((e) => [e.target, e.kind, e.amount])).toEqual([['e0', 'poison', 6], ['e1', 'poison', 6]]);
  });
});

describe('dot：目標輪到時扣血（回合開始，狀態遞減與延遲傷害之後）', () => {
  it('turns 3：之後輪到的 3 次各扣一次，第 3 次扣完移除（送 dot_hit、expire）；不看防禦中', () => {
    let b = turnOf(battle(), 'e0');
    byUid(b, 'e0').dot = { burn: { amount: 7, turns: 3 } };
    byUid(b, 'e0').status.guard = 9;
    const hits = [];
    let r;
    for (let i = 0; i < 3; i++) {
      r = act(b, { type: 'skill', skill: 'atk', target: 'e1' }, data);
      hits.push(...r.log.filter((e) => e.type === 'dot_hit'));
      b = again(r, 'e0');
    }
    expect(hits).toEqual([
      { type: 'dot_hit', uid: 'e0', kind: 'burn', amount: 7, hp: 43 },
      { type: 'dot_hit', uid: 'e0', kind: 'burn', amount: 7, hp: 36 },
      { type: 'dot_hit', uid: 'e0', kind: 'burn', amount: 7, hp: 29 },
    ]);
    expect(r.log).toContainEqual({ type: 'expire', uid: 'e0', kind: 'dot', key: 'burn' });
    expect(byUid(r.battle, 'e0').dot).toBeUndefined();
  });
  it('順序：狀態遞減 → 延遲傷害 → 灼燒 → 中毒（固定順序，和施加先後無關）', () => {
    const b = turnOf(battle(), 'e0');
    Object.assign(byUid(b, 'e0'), { dot: { poison: { amount: 2, turns: 2 }, burn: { amount: 3, turns: 2 } }, delayed: [{ amount: 4, turns: 1, source: 'p0' }] });
    byUid(b, 'e0').status.guard = 1;
    const r = act(b, { type: 'skill', skill: 'atk', target: 'e1' }, data);
    const seq = r.log.filter((e) => ['expire', 'delayed_hit', 'dot_hit'].includes(e.type)).map((e) => `${e.type}:${e.kind ?? e.key ?? ''}`);
    expect(seq).toEqual(['expire:status', 'delayed_hit:', 'dot_hit:burn', 'dot_hit:poison']);
    expect(byUid(r.battle, 'e0').dot).toEqual({ burn: { amount: 3, turns: 1 }, poison: { amount: 2, turns: 1 } });
  });
  it('睡眠、定身被跳過的回合也會扣；扣血不會叫醒睡眠', () => {
    for (const st of ['sleep', 'bind']) {
      const b = turnOf(battle(), 'e0');
      byUid(b, 'e0').dot = { poison: { amount: 5, turns: 2 } };
      byUid(b, 'e0').status[st] = 9;
      const r = act(b, { type: 'skill', skill: 'atk', target: 'e1' }, data);
      expect(r.log.find((e) => e.type === 'dot_hit')?.amount, st).toBe(5);
      if (st === 'sleep') {
        expect(byUid(r.battle, 'e0').status.sleep).toBeGreaterThan(0);
        expect(r.log.some((e) => e.type === 'wake')).toBe(false);
      }
    }
  });
  it('打倒敵人：倒下、清掉還沒扣完的部分；全部倒下就勝利', () => {
    const b = turnOf(battle(), 'e0');
    Object.assign(byUid(b, 'e0'), { hp: 3, dot: { burn: { amount: 5, turns: 3 }, poison: { amount: 5, turns: 3 } } });
    Object.assign(byUid(b, 'e1'), { alive: false, hp: 0 });
    const r = act(b, { type: 'skill', skill: 'atk', target: 'e0' }, data); // 3 → 2，輪到 e0 時灼燒 5 打倒，中毒不再扣
    expect(r.log.filter((e) => e.type === 'dot_hit')).toEqual([{ type: 'dot_hit', uid: 'e0', kind: 'burn', amount: 5, hp: 0 }]);
    expect(r.log).toContainEqual({ type: 'defeated', uid: 'e0' });
    expect(byUid(r.battle, 'e0').dot).toBeUndefined();
    expect(r.battle.outcome).toBe('victory');
  });
  it('我方扣血後沒倒：照常扣、回合數 −1，不進敵人的階段判斷（不丟錯）', () => {
    const b = mkBattle([
      unit('p0', 'party', { atk: 20 }, { skills: ['atk'] }),
      unit('p1', 'party', { spd: 10 }, { hp: 20, dot: { poison: { amount: 4, turns: 2 } } }),
      unit('e0', 'enemy', { spd: 1 }, { intent: { skill: 'atk', target: 'p0' } }),
    ], { actor: 'p0' });
    const r = act(turnOf(b, 'p1'), { type: 'skill', skill: 'atk', target: 'e0' }, data);
    expect(r.log).toContainEqual({ type: 'dot_hit', uid: 'p1', kind: 'poison', amount: 4, hp: 16 });
    expect(byUid(r.battle, 'p1')).toMatchObject({ alive: true, hp: 16, dot: { poison: { amount: 4, turns: 1 } } });
    expect(r.battle.actor).toBe('p1');
  });
  it('寫壞的一筆（amount 不是有限數）：拿掉、不扣血，生命不會變成 NaN', () => {
    const b = turnOf(battle(), 'e0');
    byUid(b, 'e0').dot = { burn: { amount: 'x', turns: 2 }, poison: { amount: 3, turns: 2 } };
    const r = act(b, { type: 'skill', skill: 'atk', target: 'e1' }, data);
    expect(r.log.filter((e) => e.type === 'dot_hit')).toEqual([{ type: 'dot_hit', uid: 'e0', kind: 'poison', amount: 3, hp: 47 }]);
    expect(byUid(r.battle, 'e0').dot).toEqual({ poison: { amount: 3, turns: 1 } });
  });
  it('打倒我方：倒下的處理和一般傷害相同', () => {
    const b = mkBattle([
      unit('p0', 'party', { atk: 20 }, { skills: ['atk'] }),
      unit('p1', 'party', { spd: 10 }, { hp: 2, dot: { poison: { amount: 4, turns: 2 } } }),
      unit('e0', 'enemy', { spd: 1 }, { intent: { skill: 'atk', target: 'p0' } }),
    ], { actor: 'p0' });
    const r = act(turnOf(b, 'p1'), { type: 'skill', skill: 'atk', target: 'e0' }, data);
    expect(r.log).toContainEqual({ type: 'dot_hit', uid: 'p1', kind: 'poison', amount: 4, hp: 0 });
    expect(r.log).toContainEqual({ type: 'defeated', uid: 'p1' });
    expect(byUid(r.battle, 'p1')).toMatchObject({ alive: false, hp: 0 });
  });
});

describe('dot：打倒時的階段（比照延遲傷害、噩夢）', () => {
  const pdata = {
    ...data,
    enemies: [{ id: 'boss_x', name: '假首領', stats: { hp: 50, sp: 0, atk: 10, def: 0, spd: 10, will: 0, eva: 0 }, skills: ['atk'], ai: [{ skill: 'atk' }],
      phases: [{ hp_lte_pct: 50, on_kill: true }, { hp_lte_pct: 80 }] }],
  };
  const mk = (amount) => {
    const b = mkBattle([
      unit('p0', 'party', { atk: 20 }, { skills: ['atk'] }),
      unit('e0', 'enemy', { hp: 50, def: 0, spd: 10 }, { id: 'boss_x', intent: { skill: 'atk', target: 'p0' }, dot: { burn: { amount, turns: 2 } } }),
    ], { actor: 'p0' });
    return turnOf(b, 'e0');
  };
  it('跨過門檻：沒倒時照常進入階段；打倒時觸發 on_kill 階段再倒下', () => {
    const hurt = act(mk(15), { type: 'skill', skill: 'atk', target: 'e0' }, pdata);
    expect(hurt.log.filter((e) => e.type === 'phase').map((e) => e.index)).toEqual([1]); // 70% ≤ 80%
    const kill = act(mk(99), { type: 'skill', skill: 'atk', target: 'e0' }, pdata);
    const i = (pred) => kill.log.findIndex(pred);
    expect(i((e) => e.type === 'dot_hit')).toBeGreaterThanOrEqual(0);
    expect(i((e) => e.type === 'phase' && e.index === 0)).toBeGreaterThan(i((e) => e.type === 'dot_hit'));
    expect(i((e) => e.type === 'defeated' && e.uid === 'e0')).toBeGreaterThan(i((e) => e.type === 'phase' && e.index === 0));
  });
});

describe('dot：cure 解除', () => {
  it('解除灼燒或中毒（另一種留著）；沒有時送 cure_none', () => {
    const b = battle();
    byUid(b, 'e0').dot = { burn: { amount: 5, turns: 2 }, poison: { amount: 3, turns: 2 } };
    let r = applyBattleEffect(b, { type: 'cure', status: 'burn' }, 'p0', 'e0', data);
    expect(byUid(r.battle, 'e0').dot).toEqual({ poison: { amount: 3, turns: 2 } });
    expect(r.log).toEqual([{ type: 'cure', source: 'p0', target: 'e0', status: 'burn' }]);
    r = applyBattleEffect(r.battle, { type: 'cure', status: 'poison' }, 'p0', 'e0', data);
    expect(byUid(r.battle, 'e0').dot).toBeUndefined();
    r = applyBattleEffect(r.battle, { type: 'cure', status: 'poison' }, 'p0', 'e0', data);
    expect(r.log).toEqual([{ type: 'cure_none', source: 'p0', target: 'e0', status: 'poison' }]);
  });
});

describe('dot：沒有持續傷害的戰鬥完全不變', () => {
  it('沒施加過持續傷害的單位沒有 dot 欄位（戰鬥狀態的形狀和以前相同）', () => {
    let b = turnOf(battle(), 'e0');
    const r = act(b, { type: 'skill', skill: 'rand_hit', target: 'e0' }, data);
    for (const u of r.battle.units) expect(Object.hasOwn(u, 'dot'), u.uid).toBe(false);
    expect(r.log.some((e) => e.type === 'dot' || e.type === 'dot_hit')).toBe(false);
  });
  it('不多取亂數：會取亂數的傷害招接 dot，和同一招拿掉 dot 的版本，亂數狀態與傷害相同', () => {
    const withDot = act(battle(), { type: 'skill', skill: 'rand_singe', target: 'e1' }, data);
    const plain = act(battle(), { type: 'skill', skill: 'rand_hit', target: 'e1' }, data);
    expect(withDot.battle.rng).toEqual(plain.battle.rng);
    expect(withDot.battle.rng).not.toEqual(battle().rng); // 傷害本身確實取了亂數
    expect(withDot.log.find((e) => e.type === 'damage')).toEqual(plain.log.find((e) => e.type === 'damage'));
  });
});
