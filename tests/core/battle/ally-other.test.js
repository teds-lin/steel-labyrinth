// M9 目標類型 ally_other：我方單體、不含自己。全部用假 id。
import { describe, it, expect } from 'vitest';
import { act, advanceEnemy, commands } from '../../../web/src/core/battle/engine.js';
import { chooseTarget } from '../../../web/src/core/battle/ai.js';
import { validateBundle } from '../../../web/src/core/validate.js';
import { unit, mkBattle, byUid } from './helpers.js';

const data = {
  skills: [
    { id: 'atk', name: '攻擊', target: 'enemy', effects: [{ type: 'damage', fixed: 1 }] },
    { id: 'shield_x', name: '援手', target: 'ally_other', effects: [{ type: 'status', status: 'guard', turns: 2 }] },
    { id: 'patch_x', name: '互補', target: 'ally_other', effects: [{ type: 'heal', amount: 10 }] },
  ],
  enemies: [{ id: 'fogwalker', name: '霧行者', stats: { hp: 50, sp: 0, atk: 10, def: 0, spd: 10, will: 0, eva: 0 }, skills: ['atk', 'patch_x'], ai: [{ skill: 'patch_x' }] }],
  items: [],
};
const battle = (over = {}) => mkBattle([
  unit('p0', 'party', {}, { skills: ['atk', 'shield_x'] }),
  unit('p1', 'party'),
  unit('e0', 'enemy', {}, { intent: { skill: 'atk', target: 'p0' } }),
  unit('e1', 'enemy', {}, { intent: { skill: 'atk', target: 'p0' } }),
], { actor: 'p0', ...over });

describe('ally_other', () => {
  it('commands 的目標不含自己；只剩自己時不能用', () => {
    const c = commands(battle(), data).skills.find((x) => x.id === 'shield_x');
    expect(c.targets).toEqual(['p1']);
    const b = battle(); byUid(b, 'p1').alive = false; byUid(b, 'p1').hp = 0;
    const c2 = commands(b, data).skills.find((x) => x.id === 'shield_x');
    expect(c2.targets).toEqual([]);
    expect(c2.usable).toBe(false);
  });
  it('對自己放丟錯；對隊友放生效', () => {
    expect(() => act(battle(), { type: 'skill', skill: 'shield_x', target: 'p0' }, data)).toThrow();
    const r = act(battle(), { type: 'skill', skill: 'shield_x', target: 'p1' }, data);
    expect(byUid(r.battle, 'p1').status.guard).toBeGreaterThan(0);
    expect(byUid(r.battle, 'p0').status.guard).toBeUndefined();
  });
  it('自動選目標（AI、模擬策略）不選自己', () => {
    const b = battle();
    byUid(b, 'p0').hp = 1; // 自己生命最低也不選
    expect(chooseTarget(b, byUid(b, 'p0'), 'ally_other')).toBe('p1');
    const solo = battle(); byUid(solo, 'p1').alive = false;
    expect(chooseTarget(solo, byUid(solo, 'p0'), 'ally_other')).toBe(null);
  });
  it('敵人用 ally_other：補隊友、不補自己', () => {
    const b = battle({ actor: 'e0' });
    byUid(b, 'e0').hp = 5; byUid(b, 'e1').hp = 20;
    byUid(b, 'e0').intent = { skill: 'patch_x', target: 'e1' };
    const r = advanceEnemy(b, data);
    expect(r.log.filter((e) => e.type === 'heal').map((e) => e.target)).toEqual(['e1']);
  });
  it('敵人只剩自己時不選 ally_other（視同條件不成立，改用別招）', async () => {
    const { decideIntentMut } = await import('../../../web/src/core/battle/ai.js');
    const d = { ...data, enemies: [{ id: 'fogwalker', name: '霧行者', stats: { hp: 50, sp: 0, atk: 10, def: 0, spd: 10, will: 0, eva: 0 }, skills: ['atk', 'patch_x'], ai: [{ skill: 'patch_x', weight: 99 }, { skill: 'atk', weight: 1 }] }] };
    const b = battle();
    byUid(b, 'e1').alive = false; byUid(b, 'e1').hp = 0;
    for (let i = 0; i < 20; i++) {
      const it = decideIntentMut(b, byUid(b, 'e0'), d);
      expect(it.skill).toBe('atk');
    }
  });
  it('validate：敵人沒有 if 的規則至少要有一條不是 ally_other', () => {
    const mk = (ai) => validateBundle({ manifest: { start: { map: 'm', spawn: 'default' }, chapters: [] }, skills: data.skills, story: [], maps: [], encounters: [], items: [], characters: [], lineages: [],
      enemies: [{ id: 'en_x', name: '甲', rank: 9, stats: { hp: 10, sp: 0, atk: 1, def: 0, spd: 1, will: 0, eva: 0 }, skills: ['atk', 'patch_x'], ai }] }).filter((e) => /en_x/.test(e) && /ally_other/.test(e));
    expect(mk([{ skill: 'patch_x', weight: 1 }]).length).toBeGreaterThan(0);
    expect(mk([{ skill: 'patch_x', weight: 1 }, { skill: 'atk', weight: 1 }])).toEqual([]);
  });
  it('validate 認得 ally_other（打錯的目標類型照樣報錯）', () => {
    const run = (target) => validateBundle({ manifest: { start: { map: 'm', spawn: 'default' }, chapters: [] }, skills: [{ id: 'sk_x', name: '甲', target, effects: [{ type: 'heal', amount: 1 }] }], story: [], maps: [], encounters: [], enemies: [], items: [], characters: [], lineages: [] })
      .filter((e) => /sk_x/.test(e) && /target/.test(e));
    expect(run('ally_other')).toEqual([]);
    expect(run('ally_others').length).toBeGreaterThan(0);
  });
});
