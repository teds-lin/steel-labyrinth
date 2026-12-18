// 交織（同一源流換譜系、保留已學能力）與「共鳴只算目前譜系的本性」：能力值、技能、標籤依 learned 合併；
// promote 的 weave；can_promote 的物件寫法；resonance_events；promotionStatus 的交織選項。
import { describe, it, expect } from 'vitest';
import { checkCondition, evalCondition } from '../../web/src/core/conditions.js';
import { applyEffect, checkEffect } from '../../web/src/core/effects.js';
import { resonanceTotal, promotionStatus } from '../../web/src/core/promotion.js';
import { deriveStats, availableSkills } from '../../web/src/core/stats.js';
import { availableFieldTags } from '../../web/src/core/state.js';

const POTION = (item, resonance = 4, forced = 30) => ({ materials: [{ item, count: 1 }], resonance, forced_collapse: forced });
const data = () => ({
  items: [{ id: 'item_oil', name: '油' }, { id: 'item_ash', name: '灰' }, { id: 'item_feather', name: '羽' }, { id: 'item_gear', name: '輪' }, { id: 'item_sand', name: '沙' }],
  skills: ['attack', 'omen', 'whisper', 'swap', 'skill_a6', 'hypno', 'soothe', 'heal', 'skill_b6', 'skill_b5', 'calc', 'tally', 'shield'].map((id) => ({ id })),
  lineages: [
    {
      id: 'lin_a', source: 'src_x', weave_at: [6], resonance_events: ['event_a1', 'event_a2', 'event_a3'],
      ranks: [
        { rank: 9, name: '甲九', field: ['lin_a'], skills: ['omen'], stats: { hp: 10 } },
        { rank: 8, name: '甲八', field: ['tag_a8'], skills: ['whisper'], stats: { hp: 5 } },
        { rank: 7, name: '甲七', field: ['tag_a7'], skills: ['swap'], stats: { hp: 5 } },
        { rank: 6, name: '甲六', field: ['tag_a6'], skills: ['skill_a6'], stats: { hp: 4 }, potion: POTION('item_ash') },
      ],
    },
    {
      id: 'lin_b', source: 'src_x', weave_at: [6], resonance_events: ['event_b1', 'event_b2'],
      ranks: [
        { rank: 9, name: '乙九', field: ['tag_b9'], skills: ['hypno'], stats: { hp: 100 } },
        { rank: 8, name: '乙八', field: ['tag_b8'], skills: ['soothe'], stats: { hp: 100 } },
        { rank: 7, name: '乙七', field: ['tag_b7'], skills: ['heal'], stats: { hp: 100 } },
        { rank: 6, name: '乙六', field: ['tag_b6'], skills: ['skill_b6'], stats: { hp: 3, sp: 7 }, potion: POTION('item_feather', 6, 40) },
        { rank: 5, name: '乙五', field: ['tag_b5'], skills: ['skill_b5'], stats: { hp: 2 }, potion: POTION('item_sand') },
      ],
    },
    {
      id: 'lin_c', source: 'src_y', weave_at: [6],
      ranks: [
        { rank: 9, name: '丙九', skills: ['shield'] }, { rank: 8, name: '丙八' }, { rank: 7, name: '丙七' },
        { rank: 6, name: '丙六', potion: POTION('item_gear') },
      ],
    },
  ],
  characters: [{ id: 'hero', name: '{name}', base: { hp: 50, sp: 20, atk: 10, def: 5, spd: 10, will: 5, eva: 5 }, skills: ['attack'] }],
});
const TRACE7 = { id: 'lin_a', rank: 7, learned: [{ id: 'lin_a', from: 9, to: 7 }] };
const WOVEN = { id: 'lin_b', rank: 6, learned: [{ id: 'lin_a', from: 9, to: 7 }, { id: 'lin_b', from: 6, to: 6 }] };
const base = (over = {}) => ({
  flags: {}, items: {}, collapse: 0, resonance: {}, lineage: TRACE7, chapter: 'c4', party: [{ id: 'hero', hp: null, sp: null }], pending: null, promotions: [], ...over,
});

describe('依 learned 合併計算：交織後保留舊譜系，新譜系只從交織的階位開始', () => {
  it('能力值＝甲九 9～7 ＋ 乙九 6（不含乙九 9～7）', () => {
    const s = deriveStats('hero', base({ lineage: WOVEN }), data());
    expect(s.hp).toBe(50 + 10 + 5 + 5 + 3);
    expect(s.sp).toBe(20 + 7);
  });
  it('技能：甲九 9～7 的技能＋乙九 6 的技能', () => {
    const sk = availableSkills('hero', base({ lineage: WOVEN }), data());
    for (const id of ['omen', 'whisper', 'swap', 'skill_b6']) expect(sk).toContain(id);
    for (const id of ['hypno', 'soothe', 'heal', 'skill_a6']) expect(sk).not.toContain(id);
  });
  it('探索標籤：lin_a、tag_a8、tag_a7、tag_b6，加上入門感官的 tag_b9（起點不是讀痕者）；不含 tag_b8、tag_b7、tag_a6', () => {
    const tags = availableFieldTags(base({ lineage: WOVEN }), data());
    for (const t of ['lin_a', 'tag_a8', 'tag_a7', 'tag_b6', 'tag_b9']) expect(tags).toContain(t);
    for (const t of ['tag_b8', 'tag_b7', 'tag_a6']) expect(tags).not.toContain(t);
  });
  it('起點是讀痕者時沒有入門感官：交織進來的譜系只算交織的階位（不含 tag_b9）', () => {
    const d = data();
    d.lineages.find((l) => l.id === 'lin_a').id = 'trace';
    const lineage = { id: 'lin_b', rank: 6, learned: [{ id: 'trace', from: 9, to: 7 }, { id: 'lin_b', from: 6, to: 6 }] };
    const tags = availableFieldTags(base({ lineage }), d);
    for (const t of ['lin_a', 'tag_a8', 'tag_a7', 'tag_b6']) expect(tags).toContain(t);
    for (const t of ['tag_b9', 'tag_b8', 'tag_b7', 'tag_a6']) expect(tags).not.toContain(t);
  });
  it('沒有 learned 的舊 state 照舊：同一條譜系 rank 以上全部', () => {
    const s = deriveStats('hero', base({ lineage: { id: 'lin_a', rank: 7 } }), data());
    expect(s.hp).toBe(50 + 10 + 5 + 5);
  });
});

describe('共鳴只算目前譜系的本性（resonance_events）', () => {
  const res = { event_a1: 3, event_a3: 2, event_b1: 4, event_c1: 1 };
  it('甲九只算 event_a1、event_a2、event_a3', () => {
    expect(resonanceTotal(base({ resonance: res }), data())).toBe(5);
  });
  it('乙九只算 event_b1、event_b2', () => {
    expect(resonanceTotal(base({ lineage: WOVEN, resonance: res }), data())).toBe(4);
  });
  it('還沒有譜系（第一部序章）、或譜系沒有 resonance_events、或沒有 data：全部計入', () => {
    expect(resonanceTotal(base({ lineage: null, resonance: res }), data())).toBe(10);
    expect(resonanceTotal(base({ lineage: { id: 'lin_c', rank: 9, learned: [{ id: 'lin_c', from: 9, to: 9 }] }, resonance: res }), data())).toBe(10);
    expect(resonanceTotal(base({ resonance: res }))).toBe(10);
  });
  it('resonance_gte 用同樣的算法；它需要 data（和 can_promote 一樣）', () => {
    const s = base({ resonance: res });
    expect(evalCondition({ resonance_gte: 5 }, s, data())).toBe(true);
    expect(evalCondition({ resonance_gte: 6 }, s, data())).toBe(false);
    expect(() => evalCondition({ resonance_gte: 5 }, s)).toThrow(/需要遊戲資料/);
  });
});

describe('promote 的 weave：在 weave_at 的階位改走同一源流的另一條譜系', () => {
  const WEAVE = { promote: { lineage: 'lin_b', rank: 6, weave: true } };
  it('寫法：weave 是選填的布林', () => {
    expect(checkEffect(WEAVE)).toEqual([]);
    expect(checkEffect({ promote: { lineage: 'lin_b', rank: 6, weave: 'yes' } })).not.toEqual([]);
  });
  it('成功：learned 多一段、消耗新譜系的材料、共鳴歸零、紀錄寫新譜系；共鳴以換之前的譜系計', () => {
    const s0 = base({ items: { item_feather: 1, item_ash: 1 }, resonance: { event_a1: 6, event_b1: 9 } });
    const s = applyEffect(WEAVE, s0, data());
    expect(s.lineage).toEqual(WOVEN);
    expect(s.items).toEqual({ item_ash: 1 });
    expect(s.resonance).toEqual({});
    expect(s.promotions.at(-1)).toEqual({ lineage: 'lin_b', rank: 6, forced: false, chapter: 'c4' });
    expect(s.collapse).toBe(0);
  });
  it('換之前的譜系共鳴不足 → 硬喝（崩解加新譜系 potion 的 forced_collapse）', () => {
    const s = applyEffect(WEAVE, base({ items: { item_feather: 1 }, resonance: { event_b1: 9, event_a1: 2 } }), data());
    expect(s.promotions.at(-1).forced).toBe(true);
    expect(s.collapse).toBe(40);
  });
  it('不是 weave_at 的階位 → promote_failed（weave）', () => {
    const s0 = base({ lineage: WOVEN, items: { item_sand: 1 } });
    const s = applyEffect({ promote: { lineage: 'lin_a', rank: 5, weave: true } }, s0, { ...data(), lineages: data().lineages.map((l) => (l.id === 'lin_a' ? { ...l, ranks: [...l.ranks, { rank: 5, name: '甲五', potion: POTION('item_sand') }] } : l)) });
    expect(s.pending.at(-1)).toMatchObject({ type: 'promote_failed', promote_failed: 'weave' });
    expect(s.lineage).toEqual(WOVEN);
  });
  it('不同源流 → promote_failed（weave）', () => {
    const s = applyEffect({ promote: { lineage: 'lin_c', rank: 6, weave: true } }, base({ items: { item_gear: 1 } }), data());
    expect(s.pending.at(-1)).toMatchObject({ type: 'promote_failed', promote_failed: 'weave' });
  });
  it('weave 但目標是同一條譜系 → promote_failed（weave）；沒有 weave 卻換譜系 → 照舊 lineage', () => {
    const s1 = applyEffect({ promote: { lineage: 'lin_a', rank: 6, weave: true } }, base({ items: { item_ash: 1 } }), data());
    expect(s1.pending.at(-1)).toMatchObject({ promote_failed: 'weave' });
    const s2 = applyEffect({ promote: { lineage: 'lin_b', rank: 6 } }, base({ items: { item_feather: 1 } }), data());
    expect(s2.pending.at(-1)).toMatchObject({ promote_failed: 'lineage' });
  });
  it('不是下一階 → rank；材料不足 → materials', () => {
    const s1 = applyEffect({ promote: { lineage: 'lin_b', rank: 6, weave: true } }, base({ lineage: { id: 'lin_a', rank: 8, learned: [{ id: 'lin_a', from: 9, to: 8 }] }, items: { item_feather: 1 } }), data());
    expect(s1.pending.at(-1)).toMatchObject({ promote_failed: 'rank' });
    const s2 = applyEffect({ promote: { lineage: 'lin_b', rank: 6, weave: true } }, base(), data());
    expect(s2.pending.at(-1)).toMatchObject({ promote_failed: 'materials', missing: [{ item: 'item_feather', have: 0, need: 1 }] });
  });
  it('交織之後同譜系晉升照常：乙九 6 → 5', () => {
    const s = applyEffect({ promote: { lineage: 'lin_b', rank: 5 } }, base({ lineage: WOVEN, items: { item_sand: 1 } }), data());
    expect(s.lineage).toEqual({ id: 'lin_b', rank: 5, learned: [{ id: 'lin_a', from: 9, to: 7 }, { id: 'lin_b', from: 6, to: 5 }] });
  });
});

describe('條件 can_promote 的物件寫法 { lineage, rank }', () => {
  it('寫法：整數或 { lineage, rank }', () => {
    expect(checkCondition({ can_promote: 6 })).toEqual([]);
    expect(checkCondition({ can_promote: { lineage: 'lin_b', rank: 6 } })).toEqual([]);
    expect(checkCondition({ can_promote: { lineage: 'lin_b' } })).not.toEqual([]);
    expect(checkCondition({ can_promote: { lineage: '', rank: 6 } })).not.toEqual([]);
    expect(checkCondition({ can_promote: { lineage: 'lin_b', rank: 6, x: 1 } })).not.toEqual([]);
  });
  it('交織選項：weave_at、同一源流、下一階、新譜系的材料齊全', () => {
    const d = data();
    expect(evalCondition({ can_promote: { lineage: 'lin_b', rank: 6 } }, base({ items: { item_feather: 1 } }), d)).toBe(true);
    expect(evalCondition({ can_promote: { lineage: 'lin_b', rank: 6 } }, base({ items: { item_ash: 1 } }), d)).toBe(false);
    expect(evalCondition({ can_promote: { lineage: 'lin_c', rank: 6 } }, base({ items: { item_gear: 1 } }), d)).toBe(false);
    expect(evalCondition({ can_promote: { lineage: 'lin_a', rank: 6 } }, base({ items: { item_ash: 1 } }), d)).toBe(true);
  });
  it('整數寫法照舊：只看目前譜系', () => {
    expect(evalCondition({ can_promote: 6 }, base({ items: { item_ash: 1 } }), data())).toBe(true);
    expect(evalCondition({ can_promote: 6 }, base({ items: { item_feather: 1 } }), data())).toBe(false);
  });
});

describe('promotionStatus 列出交織選項', () => {
  it('階 7、下一階 6 是 weave_at：weaves 列出同一源流的其他譜系（不含不同源流）', () => {
    const st = promotionStatus(base({ items: { item_feather: 1 } }), data());
    expect(st.next).toMatchObject({ lineage: 'lin_a', rank: 6 });
    expect(st.weaves).toEqual([{ lineage: 'lin_b', rank: 6, name: '乙六', canPromote: true }]);
  });
  it('下一階不是 weave_at：weaves 是空陣列', () => {
    expect(promotionStatus(base({ lineage: WOVEN }), data()).weaves).toEqual([]);
  });
});

describe('審查修正：交織選項與上限', () => {
  it('目前譜系沒有下一階、只能交織時，promotionStatus 仍列出交織選項', () => {
    const d = data();
    d.lineages = d.lineages.map((l) => (l.id === 'lin_a' ? { ...l, ranks: l.ranks.filter((r) => r.rank !== 6) } : l));
    const st = promotionStatus(base({ items: { item_feather: 1 } }), d);
    expect(st.next).toBeNull();
    expect(st.weaves).toEqual([{ lineage: 'lin_b', rank: 6, name: '乙六', canPromote: true }]);
  });

  it('learned 已經是上限段數時，不能再交織（promote_failed：weave；不會產生讀不回來的存檔）', () => {
    const d = data();
    d.lineages = d.lineages.map((l) => ({ ...l, weave_at: [8, 7, 6, 5] }));
    const lineage = { id: 'lin_b', rank: 6, learned: [{ id: 'lin_a', from: 9, to: 9 }, { id: 'lin_b', from: 8, to: 8 }, { id: 'lin_a', from: 7, to: 7 }, { id: 'lin_b', from: 6, to: 6 }] };
    d.lineages.find((l) => l.id === 'lin_a').ranks.push({ rank: 5, name: '甲五', potion: POTION('item_sand') });
    const s = applyEffect({ promote: { lineage: 'lin_a', rank: 5, weave: true } }, base({ lineage, items: { item_sand: 1 } }), d);
    expect(s.pending.at(-1)).toMatchObject({ promote_failed: 'weave' });
    expect(s.lineage).toEqual(lineage);
  });
});
