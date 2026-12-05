// 跨部交接：效果 begin_part（每一部開場清掉前一部用不到的旗標與劇情道具）。全部用假 id。
import { describe, it, expect } from 'vitest';
import { applyEffect, applyEffects, checkEffect } from '../../web/src/core/effects.js';
import { serialize, deserialize } from '../../web/src/core/save.js';
import { newGame } from '../../web/src/core/state.js';

const data = {
  items: [
    { id: 'old_key', name: '舊鑰匙' }, // 劇情道具（沒有效果）
    { id: 'tonic', name: '補藥', target: 'ally', battle_effects: [{ heal: 10 }] }, // 消耗品（戰鬥用）
    { id: 'salve', name: '藥膏', field_effects: [{ heal_party: true }] }, // 消耗品（地圖用）
    { id: 'keepsake', name: '紀念品' }, // 劇情道具，但列在 keep_items
  ],
};
const bp = (extra = {}) => ({ begin_part: { id: 'px', keep_flags: ['pa_end_good', 'px_new_game'], keep_items: ['keepsake'], ...extra } });
const before = () => ({
  ...newGame({ name: '測試', manifest: { start: { map: 'map_a', spawn: 'default' } } }),
  flags: { pa_end_good: true, pa_secret_seen: true, 'enter:map_a': true, 'trigger:t1': true, 'trade:g_once': true, px_new_game: true },
  items: { old_key: 1, tonic: 3, salve: 2, keepsake: 1, unknown_thing: 1 },
  ammo: 4,
});

describe('begin_part：寫法檢查', () => {
  it('合法寫法', () => {
    expect(checkEffect(bp())).toEqual([]);
    expect(checkEffect({ begin_part: { id: 'px', keep_flags: [], keep_items: [] } })).toEqual([]);
  });
  it('不合法寫法', () => {
    for (const v of [true, {}, { id: '', keep_flags: [], keep_items: [] }, { id: 'px', keep_flags: [] }, { id: 'px', keep_flags: ['a', 'a'], keep_items: [] },
      { id: 'px', keep_flags: [''], keep_items: [] }, { id: 'px', keep_flags: 'a', keep_items: [] }, { id: 'px', keep_flags: [], keep_items: [], extra: 1 }]) {
      expect(checkEffect({ begin_part: v }), JSON.stringify(v)).not.toEqual([]);
    }
  });
});

describe('begin_part：執行', () => {
  it('只留 keep_flags 的旗標（自動旗標 enter:／trigger:／trade: 也清掉），並設 part_begun', () => {
    const s = applyEffect(bp(), before(), data);
    expect(s.flags).toEqual({ pa_end_good: true, px_new_game: true, 'part_begun:px': true });
  });
  it('keep_flags 裡沒有設過的旗標不會憑空出現', () => {
    const s = applyEffect(bp({ keep_flags: ['pa_end_good', 'pa_never_set'] }), before(), data);
    expect(s.flags).toEqual({ pa_end_good: true, 'part_begun:px': true });
  });
  it('道具：有效果的（戰鬥或地圖）照留，keep_items 照留，其他（劇情道具、資料裡找不到的）清掉', () => {
    const s = applyEffect(bp(), before(), data);
    expect(s.items).toEqual({ tonic: 3, salve: 2, keepsake: 1 });
  });
  it('其他狀態（子彈、隊伍、譜系）不受影響', () => {
    const b = before();
    const s = applyEffect(bp(), b, data);
    expect(s.ammo).toBe(4);
    expect(s.party).toEqual(b.party);
    expect(s.lineage).toEqual(b.lineage);
  });
  it('每一部只執行一次：已有 part_begun 時什麼都不做', () => {
    const once = applyEffect(bp(), before(), data);
    const later = applyEffects([{ set_flag: 'px_progress' }, { give_item: 'old_key' }], once, data);
    const again = applyEffect(bp(), later, data);
    expect(again.flags).toEqual(later.flags);
    expect(again.items).toEqual(later.items);
  });
  it('不修改輸入', () => {
    const b = before();
    const copy = JSON.parse(JSON.stringify(b));
    applyEffect(bp(), b, data);
    expect(b).toEqual(copy);
  });
  it('沒有遊戲資料時丟錯（要靠道具定義判斷有沒有效果）', () => {
    expect(() => applyEffect(bp(), before())).toThrow();
  });
  it('清理後的存檔讀得回來，而且比清理前小', () => {
    const b = { ...before(), flags: { ...before().flags, ...Object.fromEntries(Array.from({ length: 150 }, (_, i) => [`pa_flag_${i}`, true])) } };
    const s = applyEffect(bp(), b, data);
    expect(deserialize(serialize(s)).flags).toEqual(s.flags);
    expect(serialize(s).length).toBeLessThan(serialize(b).length);
  });
});

describe('begin_part：隊伍上限的靜態檢查（party-flow）', async () => {
  const { partyOverflow } = await import('../../web/src/core/party-flow.js');
  const node = (id, effects, extra = {}) => ({ id, text: '…', effects, next: 'END', ...extra });
  const bundle = (openEffects) => ({
    manifest: { chapters: ['c1', 'c2'], start: { map: 'm1', spawn: 'default', dialogue: 'd_start' } },
    story: [
      { id: 'c1', dialogues: [{ id: 'd_start', start: 'n', nodes: [node('n', [{ set_flag: 'pa_x' }, { join_party: 'a' }, { chapter_end: 'c1' }])] }], end_screen: { continue: { map: 'm2', spawn: 'default', dialogue: 'd_open' } } },
      { id: 'c2', dialogues: [{ id: 'd_open', start: 'n', nodes: [node('n', openEffects, { branches: [{ if: { flag: 'pa_x' }, next: 'j' }] }), node('j', [{ join_party: 'b' }, { join_party: 'c' }])] }] },
    ],
    maps: [], encounters: [], items: [],
  });
  it('沒有 begin_part：前一部的旗標帶進來，會走到超員的分支', () => {
    expect(partyOverflow(bundle([]))).not.toBeNull();
  });
  it('begin_part 清掉不在保留清單的旗標：不會走到那個分支', () => {
    expect(partyOverflow(bundle([{ begin_part: { id: 'p2', keep_flags: [], keep_items: [] } }]))).toBeNull();
  });
  it('旗標在保留清單裡：照樣會走到', () => {
    expect(partyOverflow(bundle([{ begin_part: { id: 'p2', keep_flags: ['pa_x'], keep_items: [] } }]))).not.toBeNull();
  });
});

describe('begin_part：前幾部的記號', () => {
  it('後一部的交接保留前幾部的 part_begun（前一部的開場重播也不會再清一次）', () => {
    const s1 = applyEffect(bp(), before(), data);
    const s2 = applyEffect({ begin_part: { id: 'py', keep_flags: [], keep_items: [] } }, { ...s1, flags: { ...s1.flags, py_x: true } }, data);
    expect(s2.flags['part_begun:px']).toBe(true);
    expect(s2.flags['part_begun:py']).toBe(true);
    const again = applyEffect(bp(), { ...s2, flags: { ...s2.flags, py_progress: true } }, data);
    expect(again.flags.py_progress).toBe(true);
  });
});

describe('begin_part：交接之後讀檔修復的路線分流', async () => {
  const { continueTarget } = await import('../../web/src/core/chapter.js');
  it('依結局分流的 continue.alt：交接不會清掉結局，讀檔修復照樣去對的路線', () => {
    const d = {
      ...data,
      manifest: { chapters: ['pa_end', 'pb_c1'] },
      story: [{ id: 'pa_end', end_screen: { continue: { map: 'map_b', spawn: 'default', dialogue: 'dlg_open', alt: [{ if: { ending: 'e2' }, map: 'map_c', spawn: 'p1', dialogue: 'dlg_open' }] } } }, { id: 'pb_c1' }],
    };
    const s = applyEffect(bp(), { ...before(), ending: 'e2' }, d);
    expect(continueTarget('pa_end', s, d).map).toBe('map_c');
    expect(continueTarget('pa_end', { ...s, ending: 'other' }, d).map).toBe('map_b');
  });
});
