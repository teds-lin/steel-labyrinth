// 隊伍（M8）：set_party 一次換整隊、promote_ally 隊友晉升（存檔的 allies）、隊友能力值依 allies 的階位計算；
// validate 與隊伍上限檢查認得 set_party。
import { describe, it, expect } from 'vitest';
import { applyEffect, checkEffect } from '../../web/src/core/effects.js';
import { deriveStats, availableSkills, characterLineage } from '../../web/src/core/stats.js';
import { validateBundle } from '../../web/src/core/validate.js';

const data = () => ({
  lineages: [
    { id: 'lin_b', ranks: [{ rank: 9, name: '乙九', skills: ['hypno'], stats: { hp: 5 } }, { rank: 8, name: '乙八', skills: ['soothe'], stats: { hp: 5 } }, { rank: 7, name: '乙七', skills: ['heal'], stats: { hp: 10 } }] },
    { id: 'lin_c', ranks: [{ rank: 9, name: '丙九', skills: ['alert'] }, { rank: 8, name: '丙八', skills: ['taunt'] }, { rank: 7, name: '丙七', skills: ['cover'] }, { rank: 6, name: '丙六', skills: ['hold'], stats: { def: 8 } }] },
  ],
  characters: [
    { id: 'hero', name: '{name}', base: { hp: 60, sp: 20, atk: 10, def: 6, spd: 10, will: 10, eva: 5 }, skills: ['attack'] },
    { id: 'ally_a', name: '隊友甲', lineage: { id: 'lin_b', rank: 8 }, base: { hp: 50, sp: 30, atk: 7, def: 5, spd: 12, will: 14, eva: 5 }, skills: ['attack'] },
    { id: 'ally_b', name: '隊友乙', lineage: { id: 'lin_c', rank: 7 }, base: { hp: 70, sp: 20, atk: 9, def: 9, spd: 8, will: 10, eva: 3 }, skills: ['attack'] },
    { id: 'ally_c', name: '隊友丙', base: { hp: 40, sp: 20, atk: 6, def: 4, spd: 9, will: 12, eva: 4 }, skills: ['attack'] },
  ],
});
const st = (over = {}) => ({ party: [{ id: 'hero', hp: 30, sp: 10 }, { id: 'ally_a', hp: 12, sp: 3 }], allies: {}, ...over });

describe('set_party：一次換整隊', () => {
  it('寫法：隊友 id 的陣列（不含主角、不重複、加上主角最多 3 人）', () => {
    expect(checkEffect({ set_party: ['ally_a', 'ally_b'] })).toEqual([]);
    expect(checkEffect({ set_party: [] })).toEqual([]);
    expect(checkEffect({ set_party: ['ally_a', 'ally_b', 'ally_c'] })).not.toEqual([]);
    expect(checkEffect({ set_party: ['ally_a', 'ally_a'] })).not.toEqual([]);
    expect(checkEffect({ set_party: ['hero'] })).not.toEqual([]);
    expect(checkEffect({ set_party: 'ally_a' })).not.toEqual([]);
  });
  it('主角保留目前的生命與靈性；原本在隊上的保留，新加入的回滿；不在名單的離隊', () => {
    const s = applyEffect({ set_party: ['ally_b', 'ally_a'] }, st());
    expect(s.party).toEqual([{ id: 'hero', hp: 30, sp: 10 }, { id: 'ally_b', hp: null, sp: null }, { id: 'ally_a', hp: 12, sp: 3 }]);
    expect(applyEffect({ set_party: [] }, st()).party).toEqual([{ id: 'hero', hp: 30, sp: 10 }]);
  });
});

describe('promote_ally：隊友晉升', () => {
  it('寫法：{ id, rank }', () => {
    expect(checkEffect({ promote_ally: { id: 'ally_a', rank: 7 } })).toEqual([]);
    expect(checkEffect({ promote_ally: { id: 'ally_a' } })).not.toEqual([]);
    expect(checkEffect({ promote_ally: { id: 'hero', rank: 7 } })).not.toEqual([]);
  });
  it('寫進 allies；不在隊上也生效；階位只升不降（重播不會倒退）', () => {
    const s1 = applyEffect({ promote_ally: { id: 'ally_b', rank: 6 } }, st(), data());
    expect(s1.allies).toEqual({ ally_b: { rank: 6 } });
    const s2 = applyEffect({ promote_ally: { id: 'ally_b', rank: 7 } }, s1, data());
    expect(s2.allies).toEqual({ ally_b: { rank: 6 } });
  });
  it('資料錯誤（沒有譜系的隊友、或譜系沒有開放這一階）丟錯', () => {
    expect(() => applyEffect({ promote_ally: { id: 'ally_c', rank: 8 } }, st(), data())).toThrow(/ally_c/);
    expect(() => applyEffect({ promote_ally: { id: 'ally_a', rank: 3 } }, st(), data())).toThrow(/階位 3/);
  });
});

describe('隊友的能力值與技能依 allies 的階位', () => {
  it('隊友甲晉升到階 7：多了乙七的能力值與技能', () => {
    const d = data();
    const before = deriveStats('ally_a', st(), d);
    const after = deriveStats('ally_a', st({ allies: { ally_a: { rank: 7 } } }), d);
    expect(after.hp).toBe(before.hp + 10);
    expect(availableSkills('ally_a', st({ allies: { ally_a: { rank: 7 } } }), d)).toContain('heal');
    expect(availableSkills('ally_a', st(), d)).not.toContain('heal');
    expect(characterLineage('ally_a', st({ allies: { ally_a: { rank: 7 } } }), d)).toEqual({ id: 'lin_b', rank: 7 });
  });
  it('allies 比預設還弱（竄改）時照預設算', () => {
    expect(characterLineage('ally_b', st({ allies: { ally_b: { rank: 9 } } }), data())).toEqual({ id: 'lin_c', rank: 7 });
  });
});

const one = (id, text, extra = {}) => ({ id, start: 'n1', nodes: [{ id: 'n1', text, next: 'END', ...extra }] });
const bundle = (effects) => ({
  manifest: { chapters: ['c1'], start: { map: 'room', spawn: 'default', dialogue: 'dlg_start' }, files: {} },
  tiles: [{ id: 'floor', solid: false }], items: [],
  skills: ['attack', 'hypno', 'soothe', 'heal', 'alert', 'taunt', 'cover', 'hold'].map((id) => ({ id, name: id, target: 'enemy', effects: [{ type: 'damage', power: 100 }] })),
  ...data(),
  maps: [{ id: 'room', name: '房', tiles: ['....'], legend: { '.': 'floor' }, spawns: [{ id: 'default', x: 0, y: 0 }], objects: [{ id: 'board', x: 1, y: 0, solid: true, look: 'dlg_board' }] }],
  story: [{ id: 'c1', title: '一', end_screen: { title: '完', subtitle: '待續' }, dialogues: [one('dlg_start', '開始。'), one('dlg_board', '值班表。', { effects })] }],
});
describe('validate 與隊伍上限：set_party、promote_ally', () => {
  it('合法的 set_party、promote_ally 沒有錯誤', () => {
    expect(validateBundle(bundle([{ set_party: ['ally_a', 'ally_b'] }, { promote_ally: { id: 'ally_a', rank: 7 } }]))).toEqual([]);
  });
  it('set_party 引用不存在的角色、promote_ally 引用沒有譜系的隊友或沒開放的階位 → 報錯', () => {
    const errs = validateBundle(bundle([{ set_party: ['ghost'] }, { promote_ally: { id: 'ally_c', rank: 8 } }, { promote_ally: { id: 'ally_a', rank: 3 } }])).join('\n');
    expect(errs).toMatch(/set_party 引用不存在的角色「ghost」/);
    expect(errs).toMatch(/promote_ally.*ally_c.*沒有譜系/);
    expect(errs).toMatch(/promote_ally.*ally_a.*沒有開放階位 3/);
  });
  it('隊伍上限：set_party 換好整隊之後再 join → 超員會被抓到', () => {
    expect(validateBundle(bundle([{ set_party: ['ally_a', 'ally_b'] }, { join_party: 'ally_c' }])).join('\n')).toMatch(/隊伍上限/);
    expect(validateBundle(bundle([{ set_party: ['ally_a'] }, { join_party: 'ally_c' }])).filter((e) => /隊伍上限/.test(e))).toEqual([]);
  });
});

describe('審查修正', () => {
  const one = (id, text, extra = {}) => ({ id, start: 'n1', nodes: [{ id: 'n1', text, next: 'END', ...extra }] });
  const chars = ['a', 'b', 'c', 'd'].map((id) => ({ id, name: id, base: { hp: 50, sp: 20, atk: 7, def: 5, spd: 10, will: 10, eva: 5 }, skills: ['attack'] }));
  const room = (id, objects) => ({ id, name: id, tiles: ['.....'], legend: { '.': 'floor' }, spawns: [{ id: 'default', x: 0, y: 0 }], objects });
  const base3 = (c2Roster, c3Open) => ({
    manifest: { chapters: ['c1', 'c2', 'c3'], start: { map: 'r1', spawn: 'default', dialogue: 'dlg_s1' }, files: {} },
    tiles: [{ id: 'floor', solid: false }], items: [],
    skills: [{ id: 'attack', name: '攻擊', target: 'enemy', effects: [{ type: 'damage', power: 100 }] }],
    lineages: [], characters: [{ id: 'hero', name: '{name}', base: { hp: 60, sp: 20, atk: 10, def: 6, spd: 10, will: 10, eva: 5 }, skills: ['attack'] }, ...chars],
    maps: [room('r1', []), room('r2', [{ id: 'board', x: 1, y: 0, solid: true, look: 'dlg_roster2' }]), room('r3', [])],
    story: [
      { id: 'c1', title: '一', end_screen: { title: '完', subtitle: '續', continue: { map: 'r2', spawn: 'default', dialogue: 'dlg_s2' } },
        dialogues: [one('dlg_s1', '一。', { effects: [{ join_party: 'a' }, { join_party: 'c' }, { chapter_end: 'c1' }] })] },
      { id: 'c2', title: '二', end_screen: { title: '完', subtitle: '續', continue: { map: 'r3', spawn: 'default', dialogue: 'dlg_s3' } },
        dialogues: [one('dlg_s2', '二。', { effects: [{ chapter_end: 'c2' }] }), c2Roster] },
      { id: 'c3', title: '三', end_screen: { title: '完', subtitle: '續' }, dialogues: [c3Open] },
    ],
  });
  const roster = { id: 'dlg_roster2', start: 'n1', nodes: [{ id: 'n1', text: '值班表。', choices: [{ text: '甲乙', effects: [{ set_party: ['a', 'b'] }], next: 'END' }] }] };
  const open3 = { id: 'dlg_s3', start: 'n1', nodes: [{ id: 'n1', text: '三。', branches: [{ if: { in_party: 'c' }, next: 'n2' }], next: 'END' }, { id: 'n2', text: '丁來了。', effects: [{ join_party: 'd' }], next: 'END' }] };

  it('隊伍上限：值班表（只有 set_party 的對話）不是「本章一定會播」——玩家不碰值班表時的超員也抓得到', () => {
    expect(validateBundle(base3(roster, open3)).join('\n')).toMatch(/隊伍上限/);
  });

  it('建議寫法：強制入隊放在章節開場（continue 的對話），之後的值班表換人不會被誤報', () => {
    const r = { ...roster, nodes: [{ id: 'n1', text: '值班表。', choices: [{ text: '甲乙', effects: [{ set_party: ['a', 'b'] }], next: 'END' }, { text: '算了', next: 'END' }] }] };
    const b = base3(r, one('dlg_s3', '三。'));
    b.story[0].dialogues[0].nodes[0].effects = [{ join_party: 'a' }, { chapter_end: 'c1' }];
    b.story[1].dialogues[0].nodes[0].effects = [{ join_party: 'd' }, { chapter_end: 'c2' }]; // 第二章開場就入隊（一定有空位）
    expect(validateBundle(b).filter((e) => /隊伍上限/.test(e))).toEqual([]);
  });

  it('每章都有值班表時：上一章可能已經選滿，開場直接 join 會報超員；開場用 set_party 排好隊伍就不會', () => {
    const rosterOf = (id) => ({ id, start: 'n1', nodes: [{ id: 'n1', text: '值班表。', choices: [{ text: '甲乙', effects: [{ set_party: ['a', 'b'] }], next: 'END' }, { text: '算了', next: 'END' }] }] });
    const make = (openEffects) => {
      const b = base3(rosterOf('dlg_roster2'), one('dlg_s3', '三。'));
      // 第一章：值班表（可以不碰）與結束章節的門，都是地圖上的自由入口
      b.maps[0].objects = [{ id: 'board1', x: 1, y: 0, solid: true, look: 'dlg_roster1' }, { id: 'door1', x: 2, y: 0, solid: true, look: 'dlg_end1' }];
      b.story[0].dialogues.push(rosterOf('dlg_roster1'), one('dlg_end1', '出發。', { effects: [{ chapter_end: 'c1' }] }));
      b.story[0].dialogues[0].nodes[0].effects = [];
      b.story[1].dialogues[0].nodes[0].effects = [...openEffects, { chapter_end: 'c2' }];
      return b;
    };
    expect(validateBundle(make([{ join_party: 'c' }])).join('\n')).toMatch(/隊伍上限/);
    expect(validateBundle(make([{ set_party: ['a', 'c'] }])).filter((e) => /隊伍上限/.test(e))).toEqual([]);
  });

  it('免費可達性：只靠 set_party 入隊的隊友也算在隊上', () => {
    const b = bundle([{ set_party: ['ally_a'] }]);
    b.items = [{ id: 'key', name: '鑰匙' }];
    b.maps[0].tiles = ['.....'];
    b.maps[0].objects.push(
      { id: 'chest', x: 2, y: 0, solid: true, look: 'dlg_chest' },
      { id: 'gate', x: 3, y: 0, solid: true, look: 'dlg_gate', lock: { flag: 'gate_open', solvable_by: ['nope'], fallback: 'item:key', locked: 'dlg_gate' } },
    );
    b.story[0].dialogues.push(
      { id: 'dlg_chest', start: 'n1', nodes: [{ id: 'n1', text: '箱子。', branches: [{ if: { in_party: 'ally_a' }, next: 'n2' }], next: 'END' }, { id: 'n2', text: '隊友甲打開了。', effects: [{ give_item: 'key' }], next: 'END' }] },
      one('dlg_gate', '門。'),
    );
    expect(validateBundle(b)).toEqual([]);
  });

  it('promote_ally 的階位不比預設強（永遠沒有效果）→ validate 報錯；執行時等於預設不寫入', () => {
    expect(validateBundle(bundle([{ promote_ally: { id: 'ally_a', rank: 8 } }])).join('\n')).toMatch(/promote_ally.*ally_a.*沒有強過預設/);
    expect(applyEffect({ promote_ally: { id: 'ally_a', rank: 8 } }, st(), data()).allies).toEqual({});
  });
});

describe('選單隊員頁的譜系名稱', () => {
  it('隊友晉升後顯示新的階位名稱（和能力值、技能一致）', async () => {
    const { memberLineageLabel } = await import('../../web/src/ui/m5-view.js');
    expect(memberLineageLabel('ally_a', st(), data())).toBe('乙八（階 8）');
    expect(memberLineageLabel('ally_a', st({ allies: { ally_a: { rank: 7 } } }), data())).toBe('乙七（階 7）');
    expect(memberLineageLabel('ally_c', st(), data())).toBeNull();
    expect(memberLineageLabel('hero', st({ lineage: { id: 'lin_b', rank: 9, learned: [{ id: 'lin_b', from: 9, to: 9 }] } }), data())).toBe('乙九（階 9）');
  });
});
