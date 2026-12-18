// 敵人的狀態回合上限 status_turns_max：只限制敵對陣營施加的狀態；0＝不會中（不擲骰，送 status_immune）。全部用假 id。
import { describe, it, expect } from 'vitest';
import { fileURLToPath } from 'node:url';
import { applyBattleEffect } from '../../../web/src/core/battle/effects.js';
import { validateBundle } from '../../../web/src/core/validate.js';
import { loadBundle } from '../../../tools/lib/bundle.mjs';
import { createRng as mkRng } from '../../../web/src/core/rng.js';
import { unit, mkBattle, byUid } from './helpers.js';
import { battleData } from './fixture.js';

const STATS = { hp: 100, sp: 0, atk: 10, def: 0, spd: 10, will: 0, eva: 0 };
const dataWith = (cap) => ({
  skills: [
    { id: 'atk', name: '攻擊', target: 'enemy', effects: [{ type: 'damage', fixed: 1 }] },
  ],
  enemies: [{ id: 'boss_x', name: '假首領', stats: STATS, skills: ['atk'], ai: [{ skill: 'atk' }], ...(cap === undefined ? {} : { status_turns_max: cap }) }],
  items: [],
});
const battle = () => mkBattle([
  unit('p0', 'party', { will: 0 }),
  unit('e0', 'enemy', STATS, { id: 'boss_x', intent: { skill: 'atk', target: 'p0' } }),
  unit('e1', 'enemy', STATS, { id: 'boss_x', intent: { skill: 'atk', target: 'p0' } }),
], { actor: 'p0' });
const st = (status, turns, chance) => ({ type: 'status', status, turns, ...(chance === undefined ? {} : { chance }) });

describe('status_turns_max：敵對陣營施加時限制回合數', () => {
  it('上限 2：混亂 4 只上 2 回合，事件 turns 2', () => {
    const r = applyBattleEffect(battle(), st('confuse', 4), 'p0', 'e0', dataWith({ confuse: 2 }));
    expect(byUid(r.battle, 'e0').status.confuse).toBe(2);
    expect(r.log).toEqual([{ type: 'status', source: 'p0', target: 'e0', status: 'confuse', turns: 2 }]);
  });
  it('上限比技能的回合大：照技能的回合', () => {
    const r = applyBattleEffect(battle(), st('confuse', 2), 'p0', 'e0', dataWith({ confuse: 5 }));
    expect(byUid(r.battle, 'e0').status.confuse).toBe(2);
  });
  it('上限 0：不擲骰、送 status_immune、狀態沒寫入', () => {
    const b = battle();
    const r = applyBattleEffect(b, st('taunt', 3, 50), 'p0', 'e0', dataWith({ taunt: 0 }));
    expect(r.log).toEqual([{ type: 'status_immune', source: 'p0', target: 'e0', status: 'taunt' }]);
    expect(byUid(r.battle, 'e0').status.taunt).toBeUndefined();
    expect(r.battle.rng).toEqual(b.rng);
    // 對照：沒有上限時同一招會擲骰
    const plain = applyBattleEffect(battle(), st('taunt', 3, 50), 'p0', 'e0', dataWith());
    expect(plain.battle.rng).not.toEqual(b.rng);
  });
  it('定身上限 0：不擲骰、送 status_immune（畫面「對○○沒有效果」）、不會被跳過行動；其他狀態照常', () => {
    const b = battle();
    const cap = { silence: 1, sleep: 1, bind: 0 };
    const r = applyBattleEffect(b, st('bind', 2, 80), 'p0', 'e0', dataWith(cap));
    expect(r.log).toEqual([{ type: 'status_immune', source: 'p0', target: 'e0', status: 'bind' }]);
    expect(byUid(r.battle, 'e0').status.bind).toBeUndefined();
    expect(r.battle.rng).toEqual(b.rng);
    const s = applyBattleEffect(battle(), st('silence', 3), 'p0', 'e0', dataWith(cap));
    expect(s.log).toEqual([{ type: 'status', source: 'p0', target: 'e0', status: 'silence', turns: 1 }]);
  });
  it('噩夢上限 0：只有 status_immune，沒有 status_no_effect', () => {
    const r = applyBattleEffect(battle(), st('nightmare', 2), 'p0', 'e0', dataWith({ nightmare: 0 }));
    expect(r.log).toEqual([{ type: 'status_immune', source: 'p0', target: 'e0', status: 'nightmare' }]);
  });
  it('上限 ≥1 時機率照擲：同種子下擲骰次數與結果和沒有上限時相同', () => {
    for (let seed = 1; seed <= 20; seed++) {
      const mk = () => { const x = battle(); x.rng = mkRng(seed); return x; };
      const capped = applyBattleEffect(mk(), st('confuse', 4, 50), 'p0', 'e0', dataWith({ confuse: 1 }));
      const plain = applyBattleEffect(mk(), st('confuse', 4, 50), 'p0', 'e0', dataWith());
      expect(capped.battle.rng).toEqual(plain.battle.rng);
      expect(capped.log.map((e) => e.type)).toEqual(plain.log.map((e) => e.type));
      if (capped.log[0].type === 'status') expect(capped.log[0].turns).toBe(1);
    }
  });
  it('同陣營施放不受限制（0 也擋不住）', () => {
    const r = applyBattleEffect(battle(), st('confuse', 4), 'e1', 'e0', dataWith({ confuse: 2 }));
    expect(byUid(r.battle, 'e0').status.confuse).toBe(4);
    const r0 = applyBattleEffect(battle(), st('taunt', 3), 'e1', 'e0', dataWith({ taunt: 0 }));
    expect(byUid(r0.battle, 'e0').status.taunt).toBe(3);
    expect(r0.log.map((e) => e.type)).toEqual(['status']);
  });
  it('身上已經有較長的同一種狀態（同陣營上的）：不往下砍', () => {
    const b = battle();
    byUid(b, 'e0').status.confuse = 5;
    const r = applyBattleEffect(b, st('confuse', 4), 'p0', 'e0', dataWith({ confuse: 2 }));
    expect(byUid(r.battle, 'e0').status.confuse).toBe(5);
    expect(r.log[0]).toMatchObject({ type: 'status', turns: 5 });
  });
  it('我方角色沒有上限', () => {
    const r = applyBattleEffect(battle(), st('confuse', 4), 'e0', 'p0', dataWith({ confuse: 1 }));
    expect(byUid(r.battle, 'p0').status.confuse).toBe(4);
  });
  it('誤認上限 0：沒有改寫意圖、沒有 deceived 事件', () => {
    const r = applyBattleEffect(battle(), st('deceived', 1), 'p0', 'e0', dataWith({ deceived: 0 }));
    expect(r.log).toEqual([{ type: 'status_immune', source: 'p0', target: 'e0', status: 'deceived' }]);
    expect(byUid(r.battle, 'e0').intent).toEqual({ skill: 'atk', target: 'p0' });
  });
});

describe('status_turns_max：validate', () => {
  const room = ['###', '#.#', '###'];
  const bundle = (cap) => {
    const bd = battleData();
    const enemies = bd.enemies.map((e) => (e.id === 'fogwalker' ? { ...e, status_turns_max: cap } : e));
    return {
      manifest: { chapters: ['chap_x'], start: { map: 'room', spawn: 'default', dialogue: 'dlg_start' } },
      tiles: [{ id: 'wall', solid: true }, { id: 'floor', solid: false }],
      items: bd.items, lineages: bd.lineages, characters: bd.characters, skills: bd.skills, enemies, encounters: bd.encounters,
      maps: [{ id: 'room', name: '房間', tiles: room, legend: { '#': 'wall', '.': 'floor' }, spawns: [{ id: 'default', x: 1, y: 1, dir: 'down' }], objects: [], exits: [], triggers: [] }],
      story: [{ id: 'chap_x', title: '假章', end_screen: { title: '完' }, dialogues: [
        { id: 'dlg_start', start: 'n1', nodes: [{ id: 'n1', text: '開始', next: 'END' }] },
        { id: 'dlg_after', start: 'n1', nodes: [{ id: 'n1', text: '之後', next: 'END' }] },
        { id: 'dlg_phase', start: 'n1', nodes: [{ id: 'n1', text: '階段', next: 'END' }] },
      ] }],
    };
  };
  const capErrors = (cap) => validateBundle(bundle(cap)).filter((e) => e.includes('status_turns_max'));
  it('合法寫法零錯誤', () => {
    expect(capErrors({ confuse: 2, nightmare: 0, sleep: 9, deceived: 0, misdirect: 0 })).toEqual([]);
  });
  it('四種錯誤', () => {
    expect(capErrors([1])).toEqual(['enemies.json 敵人「fogwalker」：status_turns_max 必須是物件（狀態 → 回合上限）']);
    expect(capErrors({ dizzy: 1 })).toEqual(['enemies.json 敵人「fogwalker」：status_turns_max 不認得的狀態「dizzy」']);
    expect(capErrors({ sleep: 10 })).toEqual(['enemies.json 敵人「fogwalker」：status_turns_max.sleep 必須是 0～9 的整數，實際為 10']);
    expect(capErrors({ sleep: 1.5 })).toEqual(['enemies.json 敵人「fogwalker」：status_turns_max.sleep 必須是 0～9 的整數，實際為 1.5']);
    expect(capErrors({ deceived: 1 })).toEqual(['enemies.json 敵人「fogwalker」：status_turns_max.deceived 只能是 0（這種狀態持續到下一次行動結束，不照回合計算）']);
  });
  it('公開資料照樣通過 validate（有寫這個欄位的敵人也照上面的規則檢查過）', () => {
    const { bundle: real, errors } = loadBundle(fileURLToPath(new URL('../../../web/data/', import.meta.url)));
    expect(errors).toEqual([]);
    expect(validateBundle(real)).toEqual([]);
  });
});
