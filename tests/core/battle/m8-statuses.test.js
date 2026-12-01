// M8 戰鬥：新狀態 deceived（誤認）、misdirect（轉向）、decoy（分身）、nightmare（噩夢）、stance（定式），
// 新積木 cure（解除狀態），以及全隊閃避用現有的 buff 做到。
import { describe, it, expect } from 'vitest';
import { act, advanceEnemy } from '../../../web/src/core/battle/engine.js';
import { applyBattleEffect, checkBattleEffect, hitChance, BATTLE_STATUSES, NIGHTMARE_CAP } from '../../../web/src/core/battle/effects.js';
import { effectiveStat } from '../../../web/src/core/battle/statcalc.js';
import { chooseTarget } from '../../../web/src/core/battle/ai.js';
import { unit, mkBattle, byUid } from './helpers.js';

const data = {
  skills: [
    { id: 'atk', name: '攻擊', target: 'enemy', effects: [{ type: 'damage', fixed: 10 }] },
    { id: 'poke', name: '戳', target: 'enemy', effects: [{ type: 'damage', fixed: 5 }] },
  ],
  enemies: [{ id: 'fogwalker', name: '霧行者', stats: { hp: 50, sp: 0, atk: 10, def: 0, spd: 10, will: 0, eva: 0 }, skills: ['atk'], ai: [{ skill: 'atk' }] }],
  items: [],
};
// 我方 p0 的回合（p0 有 atk、poke）；ct 讓下一位是 e0
const battle = (over = {}) => {
  const b = mkBattle([
    unit('p0', 'party', {}, { skills: ['atk', 'poke'] }),
    unit('p1', 'party'),
    unit('e0', 'enemy', {}, { intent: { skill: 'atk', target: 'p0' } }),
    unit('e1', 'enemy', {}, { intent: { skill: 'atk', target: 'p0' } }),
  ], { actor: 'p0', ...over });
  return b;
};
const dmgTargets = (log) => log.filter((e) => e.type === 'damage').map((e) => e.target);

describe('新狀態都在 BATTLE_STATUSES 裡；cure 積木', () => {
  it('狀態清單', () => {
    for (const s of ['deceived', 'misdirect', 'decoy', 'nightmare', 'stance']) expect(BATTLE_STATUSES).toContain(s);
  });
  it('cure：移除指定狀態（寫法檢查）', () => {
    expect(checkBattleEffect({ type: 'cure', status: 'silence' })).toEqual([]);
    expect(checkBattleEffect({ type: 'cure', status: 'nope' })).not.toEqual([]);
    const b = battle();
    byUid(b, 'p1').status.silence = 2;
    const r = applyBattleEffect(b, { type: 'cure', status: 'silence' }, 'p0', 'p1', data);
    expect(byUid(r.battle, 'p1').status.silence).toBeUndefined();
    expect(r.log).toContainEqual(expect.objectContaining({ type: 'cure', target: 'p1', status: 'silence' }));
  });
});

describe('deceived（誤認）：下一次單體攻擊改打自己人（不含自己），行動後解除', () => {
  it('我方：選了敵人，結果打到隊友', () => {
    const b = battle();
    byUid(b, 'p0').status.deceived = 1;
    const r = act(b, { type: 'skill', skill: 'atk', target: 'e0' }, data);
    expect(dmgTargets(r.log)).toEqual(['p1']);
    expect(r.log).toContainEqual(expect.objectContaining({ type: 'deceived', uid: 'p0', target: 'p1' }));
    expect(byUid(r.battle, 'p0').status.deceived).toBeUndefined();
  });
  it('敵人：行動時照意圖打（改寫只在中狀態的當下發生），預兆顯示的必定成真', () => {
    const b = battle({ actor: 'e0' });
    byUid(b, 'e0').status.deceived = 1;
    byUid(b, 'e0').intent = { skill: 'atk', target: 'e1' };
    const r = advanceEnemy(b, data);
    expect(dmgTargets(r.log)).toEqual(['e1']);
    expect(r.log.some((e) => e.type === 'deceived')).toBe(false);
  });
  it('沒有其他自己人時照原本的目標', () => {
    const b = mkBattle([unit('p0', 'party', {}, { skills: ['atk'] }), unit('e0', 'enemy', {}, { intent: { skill: 'atk', target: 'p0' } })], { actor: 'p0' });
    byUid(b, 'p0').status.deceived = 1;
    expect(dmgTargets(act(b, { type: 'skill', skill: 'atk', target: 'e0' }, data).log)).toEqual(['e0']);
  });
});

describe('misdirect（轉向）：下一次單體攻擊改打對方陣營的另一個目標，行動後解除', () => {
  it('兩個敵人：選 e0，打到 e1', () => {
    const b = battle();
    byUid(b, 'p0').status.misdirect = 1;
    const r = act(b, { type: 'skill', skill: 'atk', target: 'e0' }, data);
    expect(dmgTargets(r.log)).toEqual(['e1']);
    expect(byUid(r.battle, 'p0').status.misdirect).toBeUndefined();
  });
  it('只有一個敵人：照原本的目標（不會打到自己人）', () => {
    const b = mkBattle([unit('p0', 'party', {}, { skills: ['atk'] }), unit('p1', 'party'), unit('e0', 'enemy', {}, { intent: { skill: 'atk', target: 'p0' } })], { actor: 'p0' });
    byUid(b, 'p0').status.misdirect = 1;
    expect(dmgTargets(act(b, { type: 'skill', skill: 'atk', target: 'e0' }, data).log)).toEqual(['e0']);
  });
});

describe('decoy（分身）：敵人選目標時優先（同嘲諷），閃避 +30', () => {
  it('敵人 AI 選有分身的我方', () => {
    const b = battle();
    byUid(b, 'p0').hp = 5; // 生命比例最低，平常會被選
    byUid(b, 'p1').status.decoy = 2;
    expect(chooseTarget(b, byUid(b, 'e0'), 'enemy')).toBe('p1');
  });
  it('閃避 +30（敵人打我方的命中率下降）', () => {
    const b = battle();
    const p1 = byUid(b, 'p1');
    expect(effectiveStat(p1, 'eva')).toBe(0);
    p1.status.decoy = 2;
    expect(effectiveStat(p1, 'eva')).toBe(30);
    expect(hitChance(byUid(b, 'e0'), p1)).toBe(70);
  });
});

describe('nightmare（噩夢）：睡眠中被跳過的回合扣最大生命的 8%，不會醒', () => {
  it('睡著的敵人輪到時扣血、繼續睡', () => {
    const b = battle();
    const e0 = byUid(b, 'e0');
    Object.assign(e0.status, { sleep: 9, nightmare: 9 }); // 睡眠回合數夠長，驗證扣血不會叫醒
    e0.ct = 99; e0.stats.spd = 50; // 下一位就是 e0（速度快，可能連續被跳過好幾次）
    const r = act(b, { type: 'skill', skill: 'atk', target: 'e1' }, data);
    const after = byUid(r.battle, 'e0');
    const ticks = r.log.filter((e) => e.type === 'nightmare' && e.uid === 'e0');
    const skips = r.log.filter((e) => e.type === 'sleep_skip' && e.uid === 'e0');
    expect(ticks.length).toBeGreaterThan(0);
    expect(ticks.length).toBe(skips.length); // 每個被跳過的回合扣一次
    expect(ticks.every((e) => e.amount === 4)).toBe(true); // 最大生命 50 × 8%
    expect(after.hp).toBe(50 - 4 * ticks.length);
    expect(after.status.sleep).toBeGreaterThan(0); // 不會醒
  });
  it('沒有睡著時不扣', () => {
    const b = battle();
    const e0 = byUid(b, 'e0');
    e0.status.nightmare = 3;
    e0.ct = 99; e0.stats.spd = 50;
    const r = act(b, { type: 'skill', skill: 'atk', target: 'e1' }, data);
    expect(byUid(r.battle, 'e0').hp).toBe(50);
  });
});

describe('stance（定式）：期間連續第 3 次用同一招起，傷害 ×1.3', () => {
  const again = (b) => ({ ...b, actor: 'p0', outcome: null });
  it('同一招第 1、2 次 10，第 3 次 13；換招重新計算', () => {
    let b = battle();
    byUid(b, 'p0').status.stance = 9;
    const hits = [];
    for (const sk of ['atk', 'atk', 'atk', 'poke', 'atk']) {
      const r = act(again(b), { type: 'skill', skill: sk, target: 'e0' }, data);
      hits.push(r.log.find((e) => e.type === 'damage').amount);
      b = r.battle;
      byUid(b, 'e0').hp = 50;
    }
    expect(hits).toEqual([10, 10, 13, 5, 10]);
  });
  it('沒有定式時不加成', () => {
    let b = battle();
    const hits = [];
    for (let i = 0; i < 3; i++) {
      const r = act(again(b), { type: 'skill', skill: 'atk', target: 'e0' }, data);
      hits.push(r.log.find((e) => e.type === 'damage').amount);
      b = r.battle;
    }
    expect(hits).toEqual([10, 10, 10]);
  });
});

describe('全隊閃避：用現有的 buff（閃避 +100、turns 2）就做得到', () => {
  it('閃避 +100 → 敵人打我方的命中率 0；隊友自己的回合過後仍有效', () => {
    const skills = [...data.skills, { id: 'evade', name: '閃避', target: 'ally_all', effects: [{ type: 'buff', stat: 'eva', amount: 100, turns: 2 }] }];
    const d = { ...data, skills };
    const b = battle();
    byUid(b, 'p0').skills = ['evade'];
    byUid(b, 'p1').ct = 99; byUid(b, 'p1').skills = ['poke']; // p1 在敵人之前行動
    const r1 = act(b, { type: 'skill', skill: 'evade' }, d);
    expect(r1.battle.actor).toBe('p1');
    const r2 = act(r1.battle, { type: 'skill', skill: 'poke', target: 'e0' }, d);
    expect(hitChance(byUid(r2.battle, 'e0'), byUid(r2.battle, 'p1'))).toBe(0);
  });
});

describe('定式寫成攻擊附帶 on:self 的 stance：連續用同一招就會累積', () => {
  it('第 3 次 ×1.3', () => {
    const d = { ...data, skills: [...data.skills, { id: 'form', name: '定式', target: 'enemy', effects: [{ type: 'status', status: 'stance', turns: 4, on: 'self' }, { type: 'damage', fixed: 10 }] }] };
    let b = battle();
    byUid(b, 'p0').skills = ['form'];
    const hits = [];
    for (let i = 0; i < 3; i++) {
      const r = act({ ...b, actor: 'p0', outcome: null }, { type: 'skill', skill: 'form', target: 'e0' }, d);
      hits.push(r.log.find((e) => e.type === 'damage').amount);
      b = r.battle;
      byUid(b, 'e0').hp = 50;
    }
    expect(hits).toEqual([10, 10, 13]);
  });
});

// ---------- 第一輪審查修正 ----------
const data2 = {
  skills: [
    ...data.skills,
    { id: 'trick', name: '誤導', target: 'enemy', effects: [{ type: 'status', status: 'deceived', turns: 1 }] },
    { id: 'swerve', name: '轉向', target: 'enemy', effects: [{ type: 'status', status: 'misdirect', turns: 1 }] },
    { id: 'lull', name: '夢魘', target: 'enemy', effects: [{ type: 'status', status: 'sleep', turns: 3, chance: 100 }, { type: 'status', status: 'nightmare', turns: 3, chance: 1 }] },
    { id: 'mare', name: '噩夢', target: 'enemy', effects: [{ type: 'status', status: 'nightmare', turns: 3 }] },
    { id: 'wake', name: '解除', target: 'ally', effects: [{ type: 'cure', status: 'sleep' }] },
  ],
  enemies: [
    { ...data.enemies[0], skills: ['atk', 'trick', 'swerve'] },
    { id: 'boss', name: '首領', stats: { hp: 300, sp: 0, atk: 10, def: 0, spd: 10, will: 0, eva: 0 }, skills: ['atk'], ai: [{ skill: 'atk' }],
      phases: [{ hp_lte_pct: 99, add_ai: [{ skill: 'atk' }] }, { hp_lte_pct: 0, on_kill: true, dialogue: 'dlg_last' }] },
  ],
  items: [],
};
const ALL = ['atk', 'poke', 'trick', 'swerve', 'lull', 'mare', 'wake'];
const learn = (b) => { byUid(b, 'p0').skills = ALL; return b; };

describe('誤認、轉向：回合數 1 也會生效（不參加回合遞減，下一次行動後才解除）', () => {
  it('敵人讓我方誤認（turns 1）→ 輪到我方時攻擊打到隊友，之後解除', () => {
    const b = battle({ actor: 'e0' });
    byUid(b, 'e0').intent = { skill: 'trick', target: 'p0' };
    byUid(b, 'p0').ct = 99; // 下一位是 p0
    const r1 = advanceEnemy(b, data2);
    expect(r1.battle.actor).toBe('p0');
    expect(byUid(r1.battle, 'p0').status.deceived).toBe(1);
    const r2 = act(r1.battle, { type: 'skill', skill: 'atk', target: 'e0' }, data2);
    expect(dmgTargets(r2.log)).toEqual(['p1']);
    expect(byUid(r2.battle, 'p0').status.deceived).toBeUndefined();
  });
  it('我方讓敵人誤認 → 當下改寫敵人意圖的目標（預兆顯示的就是實際會打的），行動後解除、下一次意圖正常', () => {
    const b = battle();
    byUid(b, 'e0').revealed = true;
    const r1 = act(learn(b), { type: 'skill', skill: 'trick', target: 'e0' }, data2);
    expect(r1.log).toContainEqual(expect.objectContaining({ type: 'deceived', uid: 'e0', target: 'e1' }));
    expect(byUid(r1.battle, 'e0').intent).toEqual({ skill: 'atk', target: 'e1' });
    expect(byUid(r1.battle, 'e0').revealed).toBe(true);
    const b2 = { ...r1.battle, actor: 'e0' };
    const r2 = advanceEnemy(b2, data2);
    expect(dmgTargets(r2.log)).toEqual(['e1']);
    const e0 = byUid(r2.battle, 'e0');
    expect(e0.status.deceived).toBeUndefined();
    expect(byUid(r2.battle, e0.intent.target).side).toBe('party');
  });
  it('我方讓敵人轉向 → 意圖改打我方另一人', () => {
    const r = act(learn(battle()), { type: 'skill', skill: 'swerve', target: 'e0' }, data2);
    expect(byUid(r.battle, 'e0').intent.target).toBe('p1');
    expect(r.log).toContainEqual(expect.objectContaining({ type: 'misdirect', uid: 'e0', target: 'p1' }));
  });
  it('意圖是全體技能時不改寫', () => {
    const b = battle();
    byUid(b, 'e0').intent = { skill: 'atk', target: null };
    const r = act(learn(b), { type: 'skill', skill: 'trick', target: 'e0' }, data2);
    expect(byUid(r.battle, 'e0').intent.target).toBeNull();
  });
});

describe('噩夢：要先睡著；睡著時必定生效；每跳有上限；打倒 Boss 時照樣觸發階段', () => {
  it('目標沒睡著 → 沒有效果（status_no_effect）', () => {
    const r = act(learn(battle()), { type: 'skill', skill: 'mare', target: 'e0' }, data2);
    expect(byUid(r.battle, 'e0').status.nightmare).toBeUndefined();
    expect(r.log).toContainEqual(expect.objectContaining({ type: 'status_no_effect', target: 'e0', status: 'nightmare' }));
  });
  it('同一招先催眠再噩夢：睡著了就不再擲骰（chance 1 也必中）', () => {
    const r = act(learn(battle()), { type: 'skill', skill: 'lull', target: 'e0' }, data2);
    expect(byUid(r.battle, 'e0').status).toMatchObject({ sleep: 3, nightmare: 3 });
  });
  it('每跳最多 NIGHTMARE_CAP', () => {
    const b = mkBattle([unit('p0', 'party', {}, { skills: ['atk'] }), unit('e0', 'enemy', { hp: 300 }, { id: 'boss', intent: { skill: 'atk', target: 'p0' } })], { actor: 'p0' });
    const e0 = byUid(b, 'e0');
    Object.assign(e0.status, { sleep: 9, nightmare: 9 });
    e0.ct = 99;
    const r = act(learn(b), { type: 'skill', skill: 'wake', target: 'p0' }, data2);
    const ticks = r.log.filter((e) => e.type === 'nightmare');
    expect(ticks.length).toBeGreaterThan(0);
    expect(ticks.every((e) => e.amount === NIGHTMARE_CAP)).toBe(true);
  });
  it('噩夢讓 Boss 跨過門檻 → 進入階段；打倒時 on_kill 階段在倒下前觸發', () => {
    const b = mkBattle([unit('p0', 'party', {}, { skills: ['atk'] }), unit('e0', 'enemy', { hp: 300 }, { id: 'boss', intent: { skill: 'atk', target: 'p0' } })], { actor: 'p0' });
    const e0 = byUid(b, 'e0');
    Object.assign(e0.status, { sleep: 9, nightmare: 9 });
    e0.hp = 20; e0.ct = 99; e0.stats.spd = 50;
    const r = act(learn(b), { type: 'skill', skill: 'wake', target: 'p0' }, data2);
    const types = r.log.map((e) => e.type);
    expect(r.log.filter((e) => e.type === 'phase').map((e) => e.index)).toEqual([0, 1]);
    expect(types.lastIndexOf('phase')).toBeLessThan(types.indexOf('defeated'));
    expect(r.battle.outcome).toBe('victory');
  });
});

describe('cure：目標沒有這個狀態 → cure_none（畫面有回饋）', () => {
  it('cure_none', () => {
    const r = applyBattleEffect(battle(), { type: 'cure', status: 'sleep' }, 'p0', 'p1', data);
    expect(r.log).toContainEqual(expect.objectContaining({ type: 'cure_none', target: 'p1', status: 'sleep' }));
  });
});

describe('第二輪審查修正', () => {
  it('誤認的目標先倒下 → 改打自己陣營的其他人；沒有別人時退回打對方，不會打到自己', () => {
    const b = battle();
    const r1 = act(learn(b), { type: 'skill', skill: 'trick', target: 'e0' }, data2);
    expect(byUid(r1.battle, 'e0').intent.target).toBe('e1');
    const b2 = structuredClone(r1.battle);
    Object.assign(byUid(b2, 'e1'), { alive: false, hp: 0 });
    b2.actor = 'e0';
    const r2 = advanceEnemy(b2, data2);
    const tg = dmgTargets(r2.log);
    expect(tg).toHaveLength(1);
    expect(tg[0]).not.toBe('e0');
    expect(byUid(r2.battle, tg[0]).side).toBe('party');
  });
  it('解除敵人的誤認 → 意圖的目標改回打我方', () => {
    const r1 = act(learn(battle()), { type: 'skill', skill: 'trick', target: 'e0' }, data2);
    const r2 = applyBattleEffect(r1.battle, { type: 'cure', status: 'deceived' }, 'p0', 'e0', data2);
    expect(byUid(r2.battle, byUid(r2.battle, 'e0').intent.target).side).toBe('party');
  });
  it('已經有定式時重上只更新回合數，不再送事件', () => {
    const b = battle();
    byUid(b, 'p0').status.stance = 1;
    const r = applyBattleEffect(b, { type: 'status', status: 'stance', turns: 4, on: 'self' }, 'p0', 'p0', data);
    expect(byUid(r.battle, 'p0').status.stance).toBe(4);
    expect(r.log.filter((e) => e.type === 'status')).toEqual([]);
  });
});

describe('第二輪審查修正（三個敵人）', () => {
  it('誤認目標 e2 倒下 → 繞回時跳過自己，改打 e1', () => {
    const b = mkBattle([
      unit('p0', 'party', {}, { skills: ['atk'] }),
      unit('e0', 'enemy', {}, { intent: { skill: 'atk', target: 'e2' }, status: { deceived: 1 } }),
      unit('e1', 'enemy'), unit('e2', 'enemy', {}, { alive: false, hp: 0 }),
    ], { actor: 'e0' });
    expect(dmgTargets(advanceEnemy(b, data2).log)).toEqual(['e1']);
  });
});
