// 敵人被禁聲：中禁聲的當下，已經決定的下一步要耗靈力時照 AI 規則重新決定（intent_changed）。全部用假 id。
import { describe, it, expect } from 'vitest';
import { act, advanceEnemy, isPlayerTurn, commands, intentOf } from '../../../web/src/core/battle/engine.js';
import { applyBattleEffect } from '../../../web/src/core/battle/effects.js';
import { createRng } from '../../../web/src/core/rng.js';
import { unit, mkBattle, byUid } from './helpers.js';

const HUSH = (turns) => ({ type: 'status', status: 'silence', chance: 100, turns });
const data = {
  skills: [
    { id: 'spell_x', name: '咒文', target: 'enemy', cost: { sp: 1 }, effects: [{ type: 'damage', fixed: 1 }] },
    { id: 'jab_x', name: '戳', target: 'enemy', effects: [{ type: 'damage', fixed: 1 }] },
    { id: 'hush', name: '自我禁聲', target: 'self', cost: { sp: 1 }, effects: [{ type: 'status', status: 'silence', turns: 2 }] },
    { id: 'rest', name: '休息', target: 'self', effects: [{ type: 'heal', amount: 1 }] },
    { id: 'chant', name: '吟唱', target: 'self', cost: { sp: 1 }, effects: [{ type: 'heal', amount: 1 }] },
  ],
  enemies: [
    { id: 'mute_x', name: '假禁聲者', stats: { hp: 999, sp: 99, atk: 10, def: 0, spd: 10, will: 0, eva: 0 }, skills: ['spell_x', 'jab_x', 'hush'],
      ai: [{ skill: 'spell_x', weight: 100 }, { skill: 'jab_x', weight: 1 }] },
    { id: 'plain_x', name: '假普通', stats: { hp: 999, sp: 0, atk: 10, def: 0, spd: 10, will: 0, eva: 0 }, skills: ['jab_x'], ai: [{ skill: 'jab_x', weight: 1 }] },
    // 資料錯誤（違反「要有一條沒有 if、不耗靈力的規則」）：禁聲中沒有別的可選
    { id: 'bad_x', name: '假錯誤', stats: { hp: 999, sp: 99, atk: 10, def: 0, spd: 10, will: 0, eva: 0 }, skills: ['spell_x', 'jab_x'],
      ai: [{ skill: 'spell_x', weight: 100 }, { skill: 'jab_x', weight: 1, if: { turn_gte: 99 } }] },
  ],
  items: [],
};

const P = (uid, over = {}) => unit(uid, 'party', { hp: 999, spd: 10, will: 0, eva: 0 }, { skills: ['rest', 'chant'], ...over });
const E = (uid, id = 'mute_x', over = {}) => unit(uid, 'enemy', { hp: 999, sp: id === 'plain_x' ? 0 : 99, spd: 10, will: 0 }, { id, intent: { skill: 'spell_x', target: 'p0' }, ...over });
/** 我方 p0 正在行動（施放禁聲的人是我方，鉤子才會檢查）。 */
const battle = (units = [P('p0'), E('e0')], over = {}) => mkBattle(units, { actor: 'p0', ...over });
const silence = (b, uid, turns = 2, src = 'p0') => applyBattleEffect(b, HUSH(turns), src, uid, data);

/** 推進一步：我方「休息」、敵人照意圖行動。 */
const step = (b) => (isPlayerTurn(b) ? act(b, { type: 'skill', skill: 'rest' }, data) : advanceEnemy(b, data));
/** 一直推進到 uid 行動了 n 次，回傳 { battle, actions（它的 action 事件）, log }。 */
function runActions(b, uid, n) {
  const actions = [];
  const log = [];
  for (let guard = 0; actions.length < n; guard++) {
    if (guard > 200) throw new Error('推進太多次');
    const r = step(b);
    b = r.battle;
    log.push(...r.log);
    actions.push(...r.log.filter((e) => e.type === 'action' && e.uid === uid));
  }
  return { battle: b, actions, log };
}

describe('敵人中禁聲：耗靈力的意圖照 AI 規則重新決定', () => {
  it('意圖是耗靈力的技能 → 改成不耗靈力的；log 依序是 status、intent_changed', () => {
    const r = silence(battle(), 'e0');
    expect(byUid(r.battle, 'e0').intent).toEqual({ skill: 'jab_x', target: 'p0' });
    expect(r.log.map((e) => e.type)).toEqual(['status', 'intent_changed']);
    expect(r.log[1]).toEqual({ type: 'intent_changed', uid: 'e0', skill: 'jab_x', skill_name: '戳', intent_target: 'p0', intent_target_name: 'p0', revealed: false });
  });
  it('揭露過的敵人：仍是揭露狀態、事件 revealed: true、intentOf 回新的意圖；沒揭露時 revealed: false', () => {
    const b = battle();
    byUid(b, 'e0').revealed = true;
    const r = silence(b, 'e0');
    expect(byUid(r.battle, 'e0').revealed).toBe(true);
    expect(r.log.find((e) => e.type === 'intent_changed').revealed).toBe(true);
    expect(intentOf(r.battle, 'e0', data)).toEqual({ skill: 'jab_x', target: 'p0', skill_name: '戳' });
    const hidden = silence(battle(), 'e0');
    expect(byUid(hidden.battle, 'e0').revealed).toBe(false);
    expect(hidden.log.find((e) => e.type === 'intent_changed').revealed).toBe(false);
    expect(intentOf(hidden.battle, 'e0', data)).toBe(null);
  });
  it('意圖本來就不耗靈力（含靈力 0 的敵人）→ 沒有 intent_changed，亂數完全不變', () => {
    const b1 = battle([P('p0'), E('e0', 'mute_x', { intent: { skill: 'jab_x', target: 'p0' } })]);
    const r1 = silence(b1, 'e0');
    expect(r1.log.map((e) => e.type)).toEqual(['status']);
    expect(r1.battle.rng).toEqual(b1.rng);
    expect(byUid(r1.battle, 'e0').intent).toEqual({ skill: 'jab_x', target: 'p0' });
    const b2 = battle([P('p0'), E('e0', 'plain_x', { intent: { skill: 'jab_x', target: 'p0' } })]);
    const r2 = silence(b2, 'e0');
    expect(r2.log.map((e) => e.type)).toEqual(['status']);
    expect(r2.battle.rng).toEqual(b2.rng);
  });
  it('禁聲沒上身（被抵抗）→ 意圖不變、沒有 intent_changed', () => {
    const b = battle([P('p0'), E('e0', 'mute_x', { stats: { hp: 999, sp: 99, atk: 10, def: 0, spd: 10, will: 999999, eva: 0 } })]);
    const r = applyBattleEffect(b, { type: 'status', status: 'silence', chance: 1, turns: 2 }, 'p0', 'e0', data);
    expect(r.log.map((e) => e.type)).toEqual(['status_resisted']);
    expect(byUid(r.battle, 'e0').intent).toEqual({ skill: 'spell_x', target: 'p0' });
  });
});

describe('敵人中禁聲：回合的語意', () => {
  const skillsOf = (actions) => actions.map((e) => e.skill);
  it('一直醒著：禁聲 2 → 接下來兩次行動都是 jab_x，第三次恢復抽選', () => {
    const { actions } = runActions(silence(battle(), 'e0', 2).battle, 'e0', 3);
    expect(skillsOf(actions)).toEqual(['jab_x', 'jab_x', 'spell_x']);
  });
  it('禁聲 1 → 剛好擋一次', () => {
    const { actions } = runActions(silence(battle(), 'e0', 1).battle, 'e0', 2);
    expect(skillsOf(actions)).toEqual(['jab_x', 'spell_x']);
  });
  it('睡眠 1＋禁聲 1：睡過的回合把禁聲耗掉，醒來的第一次行動仍是改寫過的 jab_x，第二次才恢復抽選', () => {
    let b = silence(battle(), 'e0', 1).battle;
    b = applyBattleEffect(b, { type: 'status', status: 'sleep', chance: 100, turns: 1 }, 'p0', 'e0', data).battle;
    const { actions, log } = runActions(b, 'e0', 2);
    expect(log.filter((e) => e.type === 'sleep_skip' && e.uid === 'e0')).toHaveLength(1);
    expect(log.findIndex((e) => e.type === 'expire' && e.uid === 'e0' && e.key === 'silence'))
      .toBeLessThan(log.findIndex((e) => e.type === 'action' && e.uid === 'e0'));
    expect(skillsOf(actions)).toEqual(['jab_x', 'spell_x']);
  });
  it('睡眠 2＋禁聲 1：同理', () => {
    let b = silence(battle(), 'e0', 1).battle;
    b = applyBattleEffect(b, { type: 'status', status: 'sleep', chance: 100, turns: 2 }, 'p0', 'e0', data).battle;
    const { actions, log } = runActions(b, 'e0', 2);
    expect(log.filter((e) => e.type === 'sleep_skip' && e.uid === 'e0')).toHaveLength(2);
    expect(skillsOf(actions)).toEqual(['jab_x', 'spell_x']);
  });
  it('對照：我方中禁聲 2 只擋 1 次行動（狀態在下指令之前遞減，既有行為）', () => {
    let b = mkBattle([P('p0'), E('e0', 'plain_x', { intent: { skill: 'jab_x', target: 'p0' } })], { actor: 'e0' });
    b = applyBattleEffect(b, HUSH(2), 'e0', 'p0', data).battle;
    const usable = [];
    for (let guard = 0; usable.length < 2; guard++) {
      if (guard > 50) throw new Error('推進太多次');
      if (isPlayerTurn(b)) usable.push(commands(b, data).skills.find((s) => s.id === 'chant').usable);
      b = step(b).battle;
    }
    expect(usable).toEqual([false, true]);
  });
});

describe('敵人中禁聲：解除、改向、正在行動的人', () => {
  it('cure 解除禁聲 → 改寫過的意圖不改回', () => {
    const b = silence(battle(), 'e0').battle;
    const r = applyBattleEffect(b, { type: 'cure', status: 'silence' }, 'p0', 'e0', data);
    expect(r.log.map((e) => e.type)).toEqual(['cure']);
    expect(byUid(r.battle, 'e0').intent).toEqual({ skill: 'jab_x', target: 'p0' });
  });
  it('誤認中再中禁聲 → 新的意圖打同陣營的另一個人，不重播誤認的訊息', () => {
    let b = battle([P('p0'), E('e0'), E('e1', 'plain_x', { intent: { skill: 'jab_x', target: 'p0' } })]);
    b = applyBattleEffect(b, { type: 'status', status: 'deceived', chance: 100, turns: 1 }, 'p0', 'e0', data).battle;
    expect(byUid(b, 'e0').intent).toEqual({ skill: 'spell_x', target: 'e1' });
    const r = silence(b, 'e0');
    expect(r.log.filter((e) => e.type === 'deceived')).toHaveLength(0);
    const ev = r.log.find((e) => e.type === 'intent_changed');
    expect(ev).toMatchObject({ skill: 'jab_x', intent_target: 'e1', intent_target_name: 'e1' });
    expect(byUid(r.battle, 'e0').intent).toEqual({ skill: 'jab_x', target: 'e1' });
  });
  it('轉向中再中禁聲 → 新的意圖改打對方陣營的另一個人，不重播轉向的訊息', () => {
    let b = battle([P('p0'), P('p1'), E('e0')]);
    b = applyBattleEffect(b, { type: 'status', status: 'misdirect', chance: 100, turns: 1 }, 'p0', 'e0', data).battle;
    expect(byUid(b, 'e0').intent).toEqual({ skill: 'spell_x', target: 'p1' });
    const r = silence(b, 'e0');
    expect(r.log.filter((e) => e.type === 'misdirect')).toHaveLength(0);
    expect(r.log.find((e) => e.type === 'intent_changed')).toMatchObject({ skill: 'jab_x', intent_target: 'p1' });
  });
  it('混亂中再中禁聲 → 新的目標可以是任一陣營（不含自己）', () => {
    const sides = new Set();
    for (let seed = 1; seed <= 60; seed++) {
      const b = battle([P('p0'), E('e0'), E('e1', 'plain_x', { intent: { skill: 'jab_x', target: 'p0' } })], { rng: createRng(seed) });
      byUid(b, 'e0').status.confuse = 3;
      const r = silence(b, 'e0');
      const ev = r.log.find((e) => e.type === 'intent_changed');
      expect(ev.skill).toBe('jab_x');
      expect(ev.intent_target).not.toBe('e0');
      sides.add(byUid(r.battle, ev.intent_target).side);
    }
    expect([...sides].sort()).toEqual(['enemy', 'party']);
  });
  it('正在行動的敵人自己中禁聲 → 鉤子不觸發（行動結束時照禁聲重新決定）', () => {
    const b = mkBattle([P('p0'), E('e0', 'mute_x', { intent: { skill: 'hush', target: 'e0' } })], { actor: 'e0' });
    const r = advanceEnemy(b, data);
    expect(r.log.some((e) => e.type === 'status' && e.target === 'e0' && e.status === 'silence')).toBe(true);
    expect(r.log.some((e) => e.type === 'intent_changed')).toBe(false);
    expect(byUid(r.battle, 'e0').intent.skill).toBe('jab_x');
  });
  it('資料錯誤時的行為：只有耗靈力的規則成立 → 重新決定後仍是耗靈力的招式，照樣執行', () => {
    const b = battle([P('p0'), E('e0', 'bad_x')]);
    const r = silence(b, 'e0');
    expect(r.log.find((e) => e.type === 'intent_changed')).toMatchObject({ skill: 'spell_x' });
    const { actions, log } = runActions(r.battle, 'e0', 1);
    expect(actions[0].skill).toBe('spell_x');
    expect(log.some((e) => e.type === 'cost' && e.uid === 'e0')).toBe(true);
  });
});
