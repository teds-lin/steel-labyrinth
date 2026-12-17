// 睡眠積木的 cancel_intent：施加睡眠時取消目標已決定的下一步，醒來（受傷、到期、cure）時照 AI 規則重新決定（intent_changed）。
// 沒有這個欄位的睡眠照舊：已決定的下一步只是延後，醒來照原本的意圖行動，亂數一次都不多擲。全部用假 id。
import { describe, it, expect } from 'vitest';
import { fileURLToPath } from 'node:url';
import { act, advanceEnemy, isPlayerTurn, intentOf } from '../../../web/src/core/battle/engine.js';
import { applyBattleEffect, checkBattleEffect } from '../../../web/src/core/battle/effects.js';
import { validateBundle } from '../../../web/src/core/validate.js';
import { loadBundle } from '../../../tools/lib/bundle.mjs';
import { nextFloat, createRng } from '../../../web/src/core/rng.js';
import { unit, mkBattle, byUid } from './helpers.js';
import { battleData } from './fixture.js';

const SLEEP = (turns, extra = {}) => ({ type: 'status', status: 'sleep', chance: 100, turns, ...extra });
const SLEEP_C = (turns) => SLEEP(turns, { cancel_intent: true });
const STATS = { hp: 100, sp: 99, atk: 10, def: 0, spd: 10, will: 0, eva: 0 };
const data = {
  skills: [
    { id: 'spell_x', name: '咒文', target: 'enemy', cost: { sp: 1 }, effects: [{ type: 'damage', fixed: 1 }] },
    { id: 'jab_x', name: '戳', target: 'enemy', effects: [{ type: 'damage', fixed: 1 }] },
    { id: 'rest', name: '休息', target: 'self', effects: [{ type: 'heal', amount: 1 }] },
    { id: 'nap_all_x', name: '假全體催眠', target: 'enemy_all', effects: [{ type: 'status', status: 'sleep', chance: 100, turns: 1, cancel_intent: true }] },
  ],
  enemies: [
    // AI 只會選 jab_x：意圖手動設成 spell_x（「已經決定的大招」），重新決定後必定變成 jab_x
    { id: 'plain_x', name: '假普通', stats: STATS, skills: ['spell_x', 'jab_x'], ai: [{ skill: 'jab_x', weight: 1 }] },
    // 禁聲用：spell_x 權重 100、jab_x 權重 1
    { id: 'mute_x', name: '假禁聲者', stats: STATS, skills: ['spell_x', 'jab_x'], ai: [{ skill: 'spell_x', weight: 100 }, { skill: 'jab_x', weight: 1 }] },
    // 階段用：生命一半以下時基本規則不成立，只剩階段加入的 spell_x
    { id: 'boss_x', name: '假首領', stats: STATS, skills: ['spell_x', 'jab_x'],
      ai: [{ skill: 'jab_x', weight: 1, if: { not: { hp_lte_pct: 50 } } }],
      phases: [{ hp_lte_pct: 50, add_ai: [{ skill: 'spell_x', weight: 1 }] }] },
  ],
  items: [],
};
const capData = (cap) => ({ ...data, enemies: data.enemies.map((e) => (e.id === 'plain_x' ? { ...e, status_turns_max: cap } : e)) });

const BIG = { skill: 'spell_x', target: 'p0' };
const P = (uid, over = {}) => unit(uid, 'party', { hp: 999, spd: 10, will: 0, eva: 0 }, { skills: ['rest', 'nap_all_x'], ...over });
const E = (uid, id = 'plain_x', over = {}) => unit(uid, 'enemy', STATS, { id, intent: { ...BIG }, ...over });
/** 我方 p0 正在行動。 */
const battle = (units = [P('p0'), E('e0')], over = {}) => mkBattle(units, { actor: 'p0', ...over });
const put = (b, eff, uid = 'e0', d = data, src = 'p0') => applyBattleEffect(b, eff, src, uid, d);

const step = (b, d = data) => (isPlayerTurn(b) ? act(b, { type: 'skill', skill: 'rest' }, d) : advanceEnemy(b, d));
/** 推進到 uid 行動了 n 次。 */
function runActions(b, uid, n, d = data) {
  const actions = [];
  const log = [];
  for (let guard = 0; actions.length < n; guard++) {
    if (guard > 200) throw new Error('推進太多次');
    const r = step(b, d);
    b = r.battle;
    log.push(...r.log);
    actions.push(...r.log.filter((e) => e.type === 'action' && e.uid === uid));
  }
  return { battle: b, actions, log };
}
const types = (log) => log.map((e) => e.type);
const changed = (log) => log.filter((e) => e.type === 'intent_changed');
const rngAfter = (rng, n) => { let r = rng; for (let i = 0; i < n; i++) [, r] = nextFloat(r); return r; };

describe('施加睡眠：cancel_intent 取消已決定的下一步（對照：沒有旗標只延後）', () => {
  it('有旗標：意圖清掉、intentOf 回 null，status 事件帶 intent_cancelled（畫面當下拿掉頭上的下一步），不擲亂數', () => {
    const b = battle();
    byUid(b, 'e0').revealed = true;
    const r = put(b, SLEEP_C(2));
    expect(r.log).toEqual([{ type: 'status', source: 'p0', target: 'e0', status: 'sleep', turns: 2, intent_cancelled: true }]);
    expect(byUid(r.battle, 'e0').intent).toBe(null);
    expect(byUid(r.battle, 'e0').revealed).toBe(true); // 揭露狀態保留（醒來重選後照樣揭露）
    expect(intentOf(r.battle, 'e0', data)).toBe(null);
    expect(r.battle.rng).toEqual(b.rng);
  });
  it('沒有旗標：意圖不變、揭露的意圖照樣顯示，status 事件沒有 intent_cancelled', () => {
    const b = battle();
    byUid(b, 'e0').revealed = true;
    const r = put(b, SLEEP(2));
    expect(r.log).toEqual([{ type: 'status', source: 'p0', target: 'e0', status: 'sleep', turns: 2 }]);
    expect(byUid(r.battle, 'e0').intent).toEqual(BIG);
    expect(intentOf(r.battle, 'e0', data)).toEqual({ ...BIG, skill_name: '咒文' });
    expect(r.battle.rng).toEqual(b.rng);
  });
});

describe('醒來：到期', () => {
  it('有旗標：跳過的回合醒來時重新決定（sleep_skip 之後送 intent_changed），醒來後照新意圖行動；多擲一次亂數', () => {
    const b = put(battle(), SLEEP_C(1)).battle;
    const { actions, log, battle: after } = runActions(b, 'e0', 1);
    const skip = log.findIndex((e) => e.type === 'sleep_skip' && e.uid === 'e0');
    const ev = log.findIndex((e) => e.type === 'intent_changed');
    expect(skip).toBeGreaterThanOrEqual(0);
    expect(ev).toBeGreaterThan(skip);
    expect(log[ev]).toEqual({ type: 'intent_changed', uid: 'e0', skill: 'jab_x', skill_name: '戳', intent_target: 'p0', intent_target_name: 'p0', revealed: false });
    expect(actions.map((e) => e.skill)).toEqual(['jab_x']);
    // 醒來重選 1 次＋行動後決定下一步 1 次（其他都不擲骰：必中、固定傷害、回復）
    expect(after.rng).toEqual(rngAfter(b.rng, 2));
  });
  it('沒有旗標：醒來照原本的意圖行動，沒有 intent_changed；亂數只有行動後決定下一步的 1 次', () => {
    const b = put(battle(), SLEEP(1)).battle;
    const { actions, log, battle: after } = runActions(b, 'e0', 1);
    expect(log.some((e) => e.type === 'sleep_skip' && e.uid === 'e0')).toBe(true);
    expect(changed(log)).toEqual([]);
    expect(actions.map((e) => e.skill)).toEqual(['spell_x']);
    expect(after.rng).toEqual(rngAfter(b.rng, 1));
  });
  it('睡 2 回合：第一次跳過時還沒醒、不重選；第二次跳過醒來才重選', () => {
    const b = put(battle(), SLEEP_C(2)).battle;
    const { log } = runActions(b, 'e0', 1);
    const skips = log.map((e, i) => (e.type === 'sleep_skip' && e.uid === 'e0' ? i : -1)).filter((i) => i >= 0);
    expect(skips).toHaveLength(2);
    const ev = log.findIndex((e) => e.type === 'intent_changed');
    expect(ev).toBeGreaterThan(skips[1]);
    expect(changed(log)).toHaveLength(1);
  });
  it('揭露過：醒來的 intent_changed 帶 revealed: true，intentOf 回新的意圖；沒揭露時 revealed: false', () => {
    const b = battle();
    byUid(b, 'e0').revealed = true;
    const r = runActions(put(b, SLEEP_C(1)).battle, 'e0', 1);
    expect(changed(r.log)[0].revealed).toBe(true);
    const hidden = runActions(put(battle(), SLEEP_C(1)).battle, 'e0', 1);
    expect(changed(hidden.log)[0].revealed).toBe(false);
  });
  it('醒來到行動之間：intentOf 回新的意圖（揭露時）', () => {
    const b = battle();
    byUid(b, 'e0').revealed = true;
    let cur = put(b, SLEEP_C(1)).battle;
    for (let guard = 0; ; guard++) {
      if (guard > 50) throw new Error('推進太多次');
      const r = step(cur);
      cur = r.battle;
      if (changed(r.log).length) break;
    }
    expect(byUid(cur, 'e0').intent).toEqual({ skill: 'jab_x', target: 'p0' });
    expect(intentOf(cur, 'e0', data)).toEqual({ skill: 'jab_x', target: 'p0', skill_name: '戳' });
  });
});

describe('醒來：受傷、cure', () => {
  const HIT = { type: 'damage', fixed: 1 };
  it('有旗標：受傷醒來 → wake 之後送 intent_changed', () => {
    const b = put(battle(), SLEEP_C(3)).battle;
    const r = put(b, HIT);
    expect(types(r.log)).toEqual(['damage', 'wake', 'intent_changed']);
    expect(byUid(r.battle, 'e0').intent).toEqual({ skill: 'jab_x', target: 'p0' });
    expect(r.battle.rng).toEqual(rngAfter(b.rng, 1));
  });
  it('沒有旗標：受傷醒來 → 只有 wake，意圖不變，不擲亂數', () => {
    const b = put(battle(), SLEEP(3)).battle;
    const r = put(b, HIT);
    expect(types(r.log)).toEqual(['damage', 'wake']);
    expect(byUid(r.battle, 'e0').intent).toEqual(BIG);
    expect(r.battle.rng).toEqual(b.rng);
  });
  it('有旗標：cure 解除睡眠 → cure 之後送 intent_changed', () => {
    const r = put(put(battle(), SLEEP_C(3)).battle, { type: 'cure', status: 'sleep' });
    expect(types(r.log)).toEqual(['cure', 'intent_changed']);
    expect(byUid(r.battle, 'e0').intent).toEqual({ skill: 'jab_x', target: 'p0' });
  });
  it('沒有旗標：cure 解除睡眠 → 意圖不變', () => {
    const b = put(battle(), SLEEP(3)).battle;
    const r = put(b, { type: 'cure', status: 'sleep' });
    expect(types(r.log)).toEqual(['cure']);
    expect(byUid(r.battle, 'e0').intent).toEqual(BIG);
    expect(r.battle.rng).toEqual(b.rng);
  });
  it('受傷倒下 → 不重選', () => {
    const b = put(battle([P('p0'), E('e0', 'plain_x', { hp: 1 }), E('e1')]), SLEEP_C(3)).battle;
    const r = put(b, HIT);
    expect(types(r.log)).toEqual(['damage', 'defeated']);
    expect(r.battle.rng).toEqual(b.rng);
  });
});

describe('不取消的情況', () => {
  it('目標是我方：目標身上的 intent 欄位不動、沒有取消標記、事件沒有 intent_cancelled', () => {
    const b = mkBattle([P('p0'), P('p1', { intent: { skill: 'jab_x', target: 'e0' } }), E('e0')], { actor: 'e0' });
    const r = applyBattleEffect(b, SLEEP_C(2), 'e0', 'p1', data);
    expect(r.log).toEqual([{ type: 'status', source: 'e0', target: 'p1', status: 'sleep', turns: 2 }]);
    expect(byUid(r.battle, 'p1').intent).toEqual({ skill: 'jab_x', target: 'e0' });
    expect(byUid(r.battle, 'p1').intentCancelled).toBeUndefined();
    expect(r.battle.rng).toEqual(b.rng);
  });
  it('回合上限 0（不會中）→ status_immune，意圖不變', () => {
    const b = battle();
    const r = put(b, SLEEP_C(2), 'e0', capData({ sleep: 0 }));
    expect(types(r.log)).toEqual(['status_immune']);
    expect(byUid(r.battle, 'e0').intent).toEqual(BIG);
    expect(r.battle.rng).toEqual(b.rng);
  });
  it('回合上限 1 → 只睡 1 回合，照樣取消；醒來重選', () => {
    const d = capData({ sleep: 1 });
    const r = put(battle(), SLEEP_C(3), 'e0', d);
    expect(r.log).toEqual([{ type: 'status', source: 'p0', target: 'e0', status: 'sleep', turns: 1, intent_cancelled: true }]);
    expect(byUid(r.battle, 'e0').intent).toBe(null);
    const { actions, log } = runActions(r.battle, 'e0', 1, d);
    expect(log.filter((e) => e.type === 'sleep_skip' && e.uid === 'e0')).toHaveLength(1);
    expect(changed(log)).toHaveLength(1);
    expect(actions.map((e) => e.skill)).toEqual(['jab_x']);
  });
  it('被抵抗 → 意圖不變', () => {
    const b = battle([P('p0'), E('e0', 'plain_x', { stats: { ...STATS, will: 999999 } })]);
    const r = put(b, SLEEP(2, { chance: 1, cancel_intent: true }));
    expect(types(r.log)).toEqual(['status_resisted']);
    expect(byUid(r.battle, 'e0').intent).toEqual(BIG);
  });
  it('正在行動的敵人（意圖正在執行）→ 不取消', () => {
    const b = mkBattle([P('p0'), E('e0')], { actor: 'e0' });
    const r = applyBattleEffect(b, SLEEP_C(2), 'e0', 'e0', data);
    expect(byUid(r.battle, 'e0').intent).toEqual(BIG);
  });
});

describe('已經在睡、再次施加', () => {
  it('沒有旗標的睡眠中再中有旗標的 → 取消（回合取較長）', () => {
    const b = put(battle(), SLEEP(3)).battle;
    const r = put(b, SLEEP_C(1));
    expect(byUid(r.battle, 'e0').status.sleep).toBe(3);
    expect(byUid(r.battle, 'e0').intent).toBe(null);
  });
  it('已經取消過再中一次 → status 事件不帶 intent_cancelled、不擲亂數，醒來只重選一次', () => {
    const b = put(battle(), SLEEP_C(1)).battle;
    const r = put(b, SLEEP_C(1));
    expect(r.log).toEqual([{ type: 'status', source: 'p0', target: 'e0', status: 'sleep', turns: 1 }]);
    expect(r.battle.rng).toEqual(b.rng);
    expect(changed(runActions(r.battle, 'e0', 1).log)).toHaveLength(1);
  });
  it('已經取消、再中沒有旗標的睡眠 → 仍是取消狀態，醒來重選', () => {
    const r = put(put(battle(), SLEEP_C(1)).battle, SLEEP(2));
    expect(byUid(r.battle, 'e0').intent).toBe(null);
    const { log, actions } = runActions(r.battle, 'e0', 1);
    expect(changed(log)).toHaveLength(1);
    expect(actions.map((e) => e.skill)).toEqual(['jab_x']);
  });
});

describe('和其他狀態、階段、噩夢的交互', () => {
  it('誤認中被取消 → 醒來重選後照樣改打同陣營的另一個人，不重播誤認的訊息', () => {
    let b = battle([P('p0'), E('e0'), E('e1')]);
    b = put(b, { type: 'status', status: 'deceived', chance: 100, turns: 1 }).battle;
    expect(byUid(b, 'e0').intent).toEqual({ skill: 'spell_x', target: 'e1' });
    b = put(b, SLEEP_C(3)).battle;
    const r = put(b, { type: 'damage', fixed: 1 });
    expect(r.log.filter((e) => e.type === 'deceived')).toHaveLength(0);
    expect(changed(r.log)[0]).toMatchObject({ skill: 'jab_x', intent_target: 'e1' });
    expect(byUid(r.battle, 'e0').intent).toEqual({ skill: 'jab_x', target: 'e1' });
  });
  it('轉向中被取消 → 醒來重選後照樣改打對方陣營的另一個人', () => {
    let b = battle([P('p0'), P('p1'), E('e0')]);
    b = put(b, { type: 'status', status: 'misdirect', chance: 100, turns: 1 }).battle;
    b = put(b, SLEEP_C(3)).battle;
    const r = put(b, { type: 'damage', fixed: 1 });
    expect(r.log.filter((e) => e.type === 'misdirect')).toHaveLength(0);
    expect(changed(r.log)[0]).toMatchObject({ skill: 'jab_x', intent_target: 'p1' });
  });
  it('取消後才中誤認 → 中的當下沒有意圖可改（沒有 deceived 事件），醒來重選後改打同陣營', () => {
    let b = put(battle([P('p0'), E('e0'), E('e1')]), SLEEP_C(3)).battle;
    const r1 = put(b, { type: 'status', status: 'deceived', chance: 100, turns: 1 });
    expect(types(r1.log)).toEqual(['status']);
    b = r1.battle;
    const r = put(b, { type: 'damage', fixed: 1 });
    expect(changed(r.log)[0]).toMatchObject({ skill: 'jab_x', intent_target: 'e1' });
  });
  it('睡著時中禁聲 → 當下不重選（沒有意圖）；醒來重選時只選不耗靈力的招', () => {
    let b = battle([P('p0'), E('e0', 'mute_x')]);
    b = put(b, SLEEP_C(3)).battle;
    const r1 = put(b, { type: 'status', status: 'silence', chance: 100, turns: 3 });
    expect(types(r1.log)).toEqual(['status']);
    expect(r1.battle.rng).toEqual(b.rng);
    const r = put(r1.battle, { type: 'damage', fixed: 1 });
    expect(changed(r.log)[0]).toMatchObject({ skill: 'jab_x' });
  });
  it('對照：沒有禁聲時醒來重選照權重（mute_x 幾乎都選 spell_x）', () => {
    const r = put(put(battle([P('p0'), E('e0', 'mute_x')]), SLEEP_C(3)).battle, { type: 'damage', fixed: 1 });
    expect(changed(r.log)[0]).toMatchObject({ skill: 'spell_x' });
  });
  it('受傷醒來同時越過階段門檻 → 先 phase 再 intent_changed，重選時階段加入的規則已經參加', () => {
    const b = put(battle([P('p0'), E('e0', 'boss_x', { hp: 60 })]), SLEEP_C(3)).battle;
    const r = put(b, { type: 'damage', fixed: 20 });
    expect(types(r.log)).toEqual(['damage', 'wake', 'phase', 'intent_changed']);
    expect(changed(r.log)[0]).toMatchObject({ skill: 'spell_x' });
  });
  it('噩夢沒打倒：跳過的回合照樣扣血、醒來時在噩夢之後重選', () => {
    let b = put(battle(), SLEEP_C(1)).battle;
    b = put(b, { type: 'status', status: 'nightmare', turns: 1 }).battle;
    const { log } = runActions(b, 'e0', 1);
    const nm = log.findIndex((e) => e.type === 'nightmare' && e.uid === 'e0');
    expect(nm).toBeGreaterThanOrEqual(0);
    expect(log.findIndex((e) => e.type === 'intent_changed')).toBeGreaterThan(nm);
  });
  it('噩夢打倒 → 不重選', () => {
    let b = put(battle([P('p0'), E('e0', 'plain_x', { hp: 1 }), E('e1')]), SLEEP_C(1)).battle;
    b = put(b, { type: 'status', status: 'nightmare', turns: 1 }).battle;
    const r = runActions(b, 'e1', 1);
    expect(r.log.some((e) => e.type === 'defeated' && e.uid === 'e0')).toBe(true);
    expect(changed(r.log)).toEqual([]);
  });
  it('取消後才被預兆看穿 → intent_revealed 帶 sleeping: true（沒有技能與目標），醒來重選時 revealed: true', () => {
    const b = put(battle(), SLEEP_C(3)).battle;
    const r1 = put(b, { type: 'reveal_intent' });
    expect(r1.log).toEqual([{
      type: 'intent_revealed', source: 'p0', target: 'e0', target_name: 'e0', sleeping: true,
      skill: null, skill_name: null, intent_target: null, intent_target_name: null,
    }]);
    expect(r1.battle.rng).toEqual(b.rng);
    expect(byUid(r1.battle, 'e0').revealed).toBe(true);
    const r = put(r1.battle, { type: 'damage', fixed: 1 });
    expect(changed(r.log)[0].revealed).toBe(true);
  });
  it('對照：沒有旗標的睡眠中被看穿 → 照舊顯示原本的意圖，沒有 sleeping', () => {
    const r = put(put(battle(), SLEEP(3)).battle, { type: 'reveal_intent' });
    expect(r.log).toEqual([{ type: 'intent_revealed', source: 'p0', target: 'e0', target_name: 'e0', skill: 'spell_x', skill_name: '咒文', intent_target: 'p0', intent_target_name: 'p0' }]);
  });
  it('對照：沒有取消的敵人沒有意圖時，預兆照舊不做事（不改 revealed）', () => {
    const b = battle([P('p0'), E('e0', 'plain_x', { intent: null })]);
    const r = put(b, { type: 'reveal_intent' });
    expect(r.log).toEqual([]);
    expect(byUid(r.battle, 'e0').revealed).toBe(false);
  });
});

describe('cancel_intent：寫法檢查', () => {
  it('積木層：只能是 true、只能用在 sleep', () => {
    expect(checkBattleEffect(SLEEP_C(2))).toEqual([]);
    expect(checkBattleEffect(SLEEP(2, { cancel_intent: false }))).toEqual(['effect：status.cancel_intent 只能寫 true，不需要時整個欄位拿掉']);
    expect(checkBattleEffect(SLEEP(2, { cancel_intent: 'yes' }))).toEqual(['effect：status.cancel_intent 只能寫 true，不需要時整個欄位拿掉']);
    expect(checkBattleEffect({ type: 'status', status: 'bind', turns: 2, cancel_intent: true }))
      .toEqual(['effect：status 的 cancel_intent 只能用在 sleep（施加睡眠時取消目標已決定的下一步）']);
    expect(checkBattleEffect({ type: 'damage', fixed: 1, cancel_intent: true })).toEqual(['effect：damage 不認得的欄位「cancel_intent」']);
  });
  it('引擎拒絕不合法的寫法', () => {
    expect(() => put(battle(), { type: 'status', status: 'bind', turns: 2, cancel_intent: true })).toThrow(/cancel_intent/);
  });

  const room = ['###', '#.#', '###'];
  const bundle = (skill) => {
    const bd = battleData();
    return {
      manifest: { chapters: ['chap_x'], start: { map: 'room', spawn: 'default', dialogue: 'dlg_start' } },
      tiles: [{ id: 'wall', solid: true }, { id: 'floor', solid: false }],
      items: bd.items, lineages: bd.lineages, characters: bd.characters, skills: [...bd.skills, skill], enemies: bd.enemies, encounters: bd.encounters,
      maps: [{ id: 'room', name: '房間', tiles: room, legend: { '#': 'wall', '.': 'floor' }, spawns: [{ id: 'default', x: 1, y: 1, dir: 'down' }], objects: [], exits: [], triggers: [] }],
      story: [{ id: 'chap_x', title: '假章', end_screen: { title: '完', subtitle: '假副標' }, dialogues: [
        { id: 'dlg_start', start: 'n1', nodes: [{ id: 'n1', text: '開始', next: 'END' }] },
        { id: 'dlg_after', start: 'n1', nodes: [{ id: 'n1', text: '之後', next: 'END' }] },
        { id: 'dlg_phase', start: 'n1', nodes: [{ id: 'n1', text: '階段', next: 'END' }] },
      ] }],
    };
  };
  const sk = (target, effect) => ({ id: 'doze_x', name: '假催眠', target, effects: [effect] });
  const errs = (skill) => validateBundle(bundle(skill)).filter((e) => e.includes('cancel_intent'));
  it('validate：合法寫法整份零錯誤（enemy、enemy_all）', () => {
    expect(validateBundle(bundle(sk('enemy', SLEEP_C(3))))).toEqual([]);
    expect(validateBundle(bundle(sk('enemy_all', SLEEP_C(3))))).toEqual([]);
  });
  it('validate：型別、狀態、目標的錯誤', () => {
    const where = 'skills.json 技能「doze_x」';
    expect(errs(sk('enemy', SLEEP(3, { cancel_intent: 1 })))).toEqual([`${where}：effects[0]：status.cancel_intent 只能寫 true，不需要時整個欄位拿掉`]);
    expect(errs(sk('enemy', { type: 'status', status: 'confuse', turns: 2, cancel_intent: true })))
      .toEqual([`${where}：effects[0]：status 的 cancel_intent 只能用在 sleep（施加睡眠時取消目標已決定的下一步）`]);
    expect(errs(sk('ally', SLEEP_C(3)))).toEqual([`${where}：effects[0] cancel_intent 只能用在以敵人為目標（enemy／enemy_all）的技能`]);
    expect(errs(sk('enemy', { ...SLEEP_C(3), on: 'self' }))).toEqual([`${where}：effects[0] cancel_intent 不能寫 on: "self"（取消的是目標敵人的下一步）`]);
    expect(errs(sk('ally', { ...SLEEP_C(3), on: 'self' }))).toEqual([`${where}：effects[0] cancel_intent 不能寫 on: "self"（取消的是目標敵人的下一步）`]);
  });
  it('validate：reveal_intent 寫 on: "self" 另給訊息；目標不對照舊', () => {
    const where = 'skills.json 技能「doze_x」';
    const rv = (skill) => validateBundle(bundle(skill)).filter((e) => e.includes('reveal_intent'));
    expect(rv(sk('enemy', { type: 'reveal_intent', on: 'self' }))).toEqual([`${where}：effects[0] reveal_intent 不能寫 on: "self"（看穿的是目標敵人的下一步）`]);
    expect(rv(sk('ally', { type: 'reveal_intent' }))).toEqual([`${where}：effects[0] reveal_intent 只能用在以敵人為目標（enemy／enemy_all）的技能`]);
  });
});

describe('沒有 cancel_intent 的睡眠積木：意圖不變', () => {
  const { bundle: real } = loadBundle(fileURLToPath(new URL('../../../web/data/', import.meta.url)));
  const sleeps = [
    ...real.skills.flatMap((s) => (Array.isArray(s.effects) ? s.effects : [])),
    ...real.items.flatMap((i) => (Array.isArray(i.battle_effects) ? i.battle_effects : [])),
  ].filter((e) => e && e.type === 'status' && e.status === 'sleep' && !Object.hasOwn(e, 'cancel_intent'));
  it('公開資料的這類睡眠積木：中了之後意圖不變、受傷醒來也不變、亂數不變', () => {
    expect(sleeps.length).toBeGreaterThan(0);
    for (const e of sleeps) {
      const { on, ...eff } = e;
      const b = battle([P('p0'), E('e0', 'plain_x', { stats: { ...STATS, will: 0 } })]);
      const r = put(b, { ...eff, chance: 100 });
      expect(byUid(r.battle, 'e0').intent).toEqual(BIG);
      const w = put(r.battle, { type: 'damage', fixed: 1 });
      expect(types(w.log)).toEqual(['damage', 'wake']);
      expect(byUid(w.battle, 'e0').intent).toEqual(BIG);
      expect(w.battle.rng).toEqual(b.rng);
    }
  });
});

describe('取消標記不殘留', () => {
  const HIT = { type: 'damage', fixed: 1 };
  it('有旗標：受傷醒來後標記清掉；再打一次只有 damage、不擲亂數', () => {
    const w = put(put(battle(), SLEEP_C(3)).battle, HIT);
    expect(byUid(w.battle, 'e0').intentCancelled).toBeUndefined();
    const r = put(w.battle, HIT);
    expect(types(r.log)).toEqual(['damage']);
    expect(r.battle.rng).toEqual(w.battle.rng);
    expect(byUid(r.battle, 'e0').intent).toEqual(byUid(w.battle, 'e0').intent);
  });
  it('對照：沒有旗標受傷醒來後再打一次也只有 damage', () => {
    const w = put(put(battle(), SLEEP(3)).battle, HIT);
    const r = put(w.battle, HIT);
    expect(types(r.log)).toEqual(['damage']);
    expect(r.battle.rng).toEqual(w.battle.rng);
  });
  it('有旗標：到期醒來、行動一次之後再受傷，不再重選', () => {
    const { battle: after } = runActions(put(battle(), SLEEP_C(1)).battle, 'e0', 1);
    expect(byUid(after, 'e0').intentCancelled).toBeUndefined();
    const b = { ...after, actor: 'p0' };
    const r = put(b, HIT);
    expect(types(r.log)).toEqual(['damage']);
    expect(r.battle.rng).toEqual(b.rng);
  });
  it('有旗標：cure 醒來後標記清掉', () => {
    const r = put(put(battle(), SLEEP_C(3)).battle, { type: 'cure', status: 'sleep' });
    expect(byUid(r.battle, 'e0').intentCancelled).toBeUndefined();
  });
  it('取消中被打倒 → 倒下的單位沒有殘留標記', () => {
    let b = put(battle([P('p0'), E('e0', 'plain_x', { hp: 1 }), E('e1')]), SLEEP_C(1)).battle;
    b = put(b, { type: 'status', status: 'nightmare', turns: 1 }).battle;
    const r = runActions(b, 'e1', 1);
    expect(byUid(r.battle, 'e0').alive).toBe(false);
    expect(byUid(r.battle, 'e0').intentCancelled).toBeUndefined();
  });
});

describe('全體技能（enemy_all）', () => {
  it('三名敵人各自取消、各自醒來重選，之後沒有殘留', () => {
    const b = battle([P('p0'), E('e0'), E('e1'), E('e2')]);
    const r = act(b, { type: 'skill', skill: 'nap_all_x' }, data);
    const st = r.log.filter((e) => e.type === 'status');
    expect(st.map((e) => [e.target, e.intent_cancelled])).toEqual([['e0', true], ['e1', true], ['e2', true]]);
    const { log, actions, battle: after } = runActions(r.battle, 'e2', 1);
    const all = [...r.log, ...log];
    expect(changed(all).map((e) => e.uid).sort()).toEqual(['e0', 'e1', 'e2']);
    expect(actions.map((e) => e.skill)).toEqual(['jab_x']);
    for (const uid of ['e0', 'e1', 'e2']) expect(byUid(after, uid).intentCancelled).toBeUndefined();
  });
});

describe('到期醒來：遞減前的禁聲、混亂照樣算（同一次遞減一起過期）', () => {
  const MUTE = (turns) => ({ type: 'status', status: 'silence', chance: 100, turns });
  it('有旗標：睡眠 1＋禁聲 1 → 醒來重選只選不耗靈力的招', () => {
    let b = put(battle([P('p0'), E('e0', 'mute_x')]), SLEEP_C(1)).battle;
    b = put(b, MUTE(1)).battle;
    const { log, actions } = runActions(b, 'e0', 1);
    expect(log.some((e) => e.type === 'expire' && e.uid === 'e0' && e.key === 'silence')).toBe(true);
    expect(changed(log)[0]).toMatchObject({ skill: 'jab_x' });
    expect(actions.map((e) => e.skill)).toEqual(['jab_x']);
  });
  it('對照：睡眠 2＋禁聲 1（禁聲早一回合過期）→ 醒來照權重選 spell_x', () => {
    let b = put(battle([P('p0'), E('e0', 'mute_x')]), SLEEP_C(2)).battle;
    b = put(b, MUTE(1)).battle;
    const { log } = runActions(b, 'e0', 1);
    expect(changed(log)[0]).toMatchObject({ skill: 'spell_x' });
  });
  it('對照：沒有旗標的睡眠 1＋禁聲 1 → 中禁聲的當下照禁聲規則改寫一次，醒來不再重選；亂數只有改寫與行動後各 1 次', () => {
    const b0 = put(battle([P('p0'), E('e0', 'mute_x')]), SLEEP(1)).battle;
    const m = put(b0, MUTE(1));
    expect(changed(m.log)).toHaveLength(1);
    const { log, actions, battle: after } = runActions(m.battle, 'e0', 1);
    expect(changed(log)).toEqual([]);
    expect(actions.map((e) => e.skill)).toEqual(['jab_x']);
    expect(after.rng).toEqual(rngAfter(b0.rng, 2));
  });
  const CONF = (turns) => ({ type: 'status', status: 'confuse', chance: 100, turns });
  const targetSides = (sleepTurns) => {
    const sides = new Set();
    for (let seed = 1; seed <= 60; seed++) {
      let b = battle([P('p0'), E('e0'), E('e1')], { rng: createRng(seed) });
      b = put(b, SLEEP_C(sleepTurns)).battle;
      b = put(b, CONF(1)).battle;
      const ev = changed(runActions(b, 'e0', 1).log).find((e) => e.uid === 'e0');
      expect(ev.intent_target).not.toBe('e0');
      sides.add(byUid(b, ev.intent_target).side);
    }
    return [...sides].sort();
  };
  it('有旗標：睡眠 1＋混亂 1 → 醒來重選的目標照混亂隨機（任一陣營）', () => {
    expect(targetSides(1)).toEqual(['enemy', 'party']);
  });
  it('對照：睡眠 2＋混亂 1（混亂早一回合過期）→ 目標照一般選法（我方）', () => {
    expect(targetSides(2)).toEqual(['party']);
  });
});
