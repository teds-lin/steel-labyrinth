// 一招解除多種狀態（技能或道具裡有兩個以上的 cure）：戰鬥紀錄只記真的解除的；一種都沒解除的目標只記一筆 cure_none（statuses 列出這招解除的種類）。
// 只有一個 cure 的招式照舊：目標沒有那個狀態時記「沒有○○」。全部用假 id 與假名稱。
import { describe, it, expect } from 'vitest';
import { act } from '../../../web/src/core/battle/engine.js';
import { unit, mkBattle, byUid } from './helpers.js';

const CURES = [{ type: 'cure', status: 'sleep' }, { type: 'cure', status: 'confuse' }, { type: 'cure', status: 'burn' }];
const data = {
  skills: [
    { id: 'atk', name: '攻擊', target: 'enemy', effects: [{ type: 'damage', fixed: 1 }] },
    { id: 'mend_many', name: '假百解', target: 'ally', effects: [...CURES, { type: 'heal', amount: 5 }] },
    { id: 'mend_all', name: '假全解', target: 'ally_all', effects: [...CURES] },
    { id: 'mend_one', name: '假單解', target: 'ally', effects: [{ type: 'cure', status: 'confuse' }, { type: 'heal', amount: 5 }] },
    { id: 'mend_fatal', name: '假誤傷', target: 'ally', effects: [{ type: 'cure', status: 'sleep' }, { type: 'damage', fixed: 999 }, { type: 'cure', status: 'confuse' }] },
    { id: 'mend_both', name: '假兩頭解', target: 'ally', effects: [{ type: 'cure', status: 'sleep' }, { type: 'cure', status: 'burn', on: 'self' }, { type: 'cure', status: 'confuse' }] },
    { id: 'mend_split', name: '假分解', target: 'ally', effects: [{ type: 'cure', status: 'sleep' }, { type: 'heal', amount: 5 }, { type: 'cure', status: 'confuse' }] },
  ],
  enemies: [{ id: 'fogwalker', name: '霧行者', stats: { hp: 50, sp: 0, atk: 10, def: 0, spd: 10, will: 0, eva: 0 }, skills: ['atk'], ai: [{ skill: 'atk' }] }],
  items: [{ id: 'fake_salts', name: '假藥鹽', desc: '假的。', target: 'ally', battle_effects: [{ type: 'cure', status: 'sleep' }, { type: 'cure', status: 'confuse' }] }],
};
const battle = () => mkBattle([
  unit('p0', 'party', {}, { skills: ['atk', 'mend_many', 'mend_all', 'mend_one', 'mend_split', 'mend_fatal', 'mend_both'], hp: 30 }),
  unit('p1', 'party', {}, { hp: 30 }),
  unit('e0', 'enemy', {}, { intent: { skill: 'atk', target: 'p0' } }),
], { actor: 'p0', items: { fake_salts: 1 } });
const cureEvents = (log) => log.filter((e) => e.type === 'cure' || e.type === 'cure_none');

describe('一招解除多種狀態', () => {
  it('只記真的解除的（包含持續傷害），不記「沒有○○」', () => {
    const b = battle();
    byUid(b, 'p1').status.confuse = 2;
    byUid(b, 'p1').dot = { burn: { amount: 3, turns: 2 } };
    const r = act(b, { type: 'skill', skill: 'mend_many', target: 'p1' }, data);
    expect(cureEvents(r.log)).toEqual([
      { type: 'cure', source: 'p0', target: 'p1', status: 'confuse' },
      { type: 'cure', source: 'p0', target: 'p1', status: 'burn' },
    ]);
    expect(byUid(r.battle, 'p1').status.confuse).toBeUndefined();
    expect(byUid(r.battle, 'p1').dot).toBeUndefined();
  });
  it('一種都沒解除：只記一筆 cure_none（statuses 照技能的順序），排在最後一個 cure 之後、後面的積木之前', () => {
    const r = act(battle(), { type: 'skill', skill: 'mend_many', target: 'p1' }, data);
    expect(cureEvents(r.log)).toEqual([{ type: 'cure_none', source: 'p0', target: 'p1', statuses: ['sleep', 'confuse', 'burn'] }]);
    const i = r.log.findIndex((e) => e.type === 'cure_none');
    expect(r.log[i + 1]).toMatchObject({ type: 'heal', target: 'p1' });
  });
  it('全體：每個目標各自判斷', () => {
    const b = battle();
    byUid(b, 'p0').status.sleep = 2;
    const r = act(b, { type: 'skill', skill: 'mend_all' }, data);
    expect(cureEvents(r.log)).toEqual([
      { type: 'cure', source: 'p0', target: 'p0', status: 'sleep' },
      { type: 'cure_none', source: 'p0', target: 'p1', statuses: ['sleep', 'confuse', 'burn'] },
    ]);
  });
  it('cure 中間夾著別的積木也一樣（彙總在最後一個 cure 之後）', () => {
    const r = act(battle(), { type: 'skill', skill: 'mend_split', target: 'p1' }, data);
    expect(r.log.filter((e) => ['cure', 'cure_none', 'heal'].includes(e.type)).map((e) => e.type)).toEqual(['heal', 'cure_none']);
  });
  it('目標在兩個 cure 之間倒下：不送 cure_none', () => {
    const r = act(battle(), { type: 'skill', skill: 'mend_fatal', target: 'p1' }, data);
    expect(r.log).toContainEqual({ type: 'defeated', uid: 'p1' });
    expect(cureEvents(r.log)).toEqual([]);
  });
  it('on: self 混用：自己和目標分開算，statuses 只列實際作用在那個人身上的種類', () => {
    const r = act(battle(), { type: 'skill', skill: 'mend_both', target: 'p1' }, data);
    expect(cureEvents(r.log)).toEqual([
      { type: 'cure_none', source: 'p0', target: 'p1', statuses: ['sleep', 'confuse'] },
      { type: 'cure_none', source: 'p0', target: 'p0', statuses: ['burn'] },
    ]);
    const b = battle();
    byUid(b, 'p0').dot = { burn: { amount: 2, turns: 2 } };
    const r2 = act(b, { type: 'skill', skill: 'mend_both', target: 'p1' }, data);
    expect(cureEvents(r2.log)).toEqual([
      { type: 'cure', source: 'p0', target: 'p0', status: 'burn' },
      { type: 'cure_none', source: 'p0', target: 'p1', statuses: ['sleep', 'confuse'] },
    ]);
  });
  it('道具也一樣', () => {
    const r = act(battle(), { type: 'item', item: 'fake_salts', target: 'p1' }, data);
    expect(cureEvents(r.log)).toEqual([{ type: 'cure_none', source: 'p0', target: 'p1', statuses: ['sleep', 'confuse'] }]);
  });
  it('只有一個 cure 的招式照舊：沒有時記「沒有○○」（status 欄位，不是 statuses）', () => {
    const r = act(battle(), { type: 'skill', skill: 'mend_one', target: 'p1' }, data);
    expect(cureEvents(r.log)).toEqual([{ type: 'cure_none', source: 'p0', target: 'p1', status: 'confuse' }]);
  });
});
