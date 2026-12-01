// 跨部銜接：結局畫面也能「繼續」（下一章已開放時）、continue 依條件分流（alt）、讀檔修復用同一套分流、
// ending 條件、mark_playtime_base 與通關回報的遊戲時間、其他起點（manifest.alt_starts）建立新遊戲。
import { describe, it, expect } from 'vitest';
import { checkCondition, evalCondition } from '../../web/src/core/conditions.js';
import { applyEffect, checkEffect } from '../../web/src/core/effects.js';
import { continueTarget, clearRecord, newGameAt } from '../../web/src/core/chapter.js';
import { sanitizeLoadedState } from '../../web/src/core/save.js';
import { newGame } from '../../web/src/core/state.js';

const room = (id, dream = false) => ({ id, name: id, ...(dream ? { dream: true } : {}), tiles: ['....'], legend: { '.': 'floor' }, spawns: [{ id: 'default', x: 1, y: 0, dir: 'down' }] });
const data = () => ({
  manifest: {
    chapters: ['finale', 'next1'],
    start: { map: 'office', spawn: 'default' },
    alt_starts: [{
      id: 'part2', label: '從第二部開始', chapter: 'next1', map: 'office2', spawn: 'default', dialogue: 'dlg_open',
      state: { lineage: { id: 'lin_a', rank: 7 }, ending: 'lamp', flags: { trusted: true }, items: { item_x: 1 }, ammo: 6, party: ['ally_a'], chapter_done: ['finale'],
        promotions: [{ lineage: 'lin_a', rank: 8, forced: false, chapter: 'c4' }] },
    }],
  },
  tiles: [{ id: 'floor', solid: false }],
  maps: [room('office'), room('office2'), room('dorm'), room('tower', true)],
  items: [{ id: 'item_x', name: '道具' }],
  lineages: [{ id: 'lin_a', ranks: [{ rank: 9, name: '甲' }, { rank: 8, name: '乙' }, { rank: 7, name: '丙' }] }],
  characters: [
    { id: 'hero', name: '{name}', base: { hp: 60, sp: 20, atk: 10, def: 6, spd: 10, will: 10, eva: 5 }, skills: [] },
    { id: 'ally_a', name: '隊友甲', base: { hp: 50, sp: 30, atk: 7, def: 5, spd: 12, will: 14, eva: 5 }, skills: [] },
  ],
  story: [
    { id: 'finale', title: '終章', endings: [{ id: 'lamp', title: '燈', dialogue: 'd' }, { id: 'fog', title: '霧', dialogue: 'd' }],
      end_screen: { title: '完', continue: { map: 'office2', spawn: 'default', dialogue: 'dlg_open', alt: [{ if: { flag: 'route_b' }, map: 'dorm', spawn: 'default', dialogue: 'dlg_dorm' }] } } },
    { id: 'next1', title: '第一章' },
  ],
});
const st = (over = {}) => ({ ...newGame({ name: '艾琳', manifest: data().manifest, maps: data().maps }), ...over });

describe('條件 ending、效果 mark_playtime_base', () => {
  it('ending：目前存檔的結局 id', () => {
    expect(checkCondition({ ending: 'lamp' })).toEqual([]);
    expect(checkCondition({ ending: '' })).not.toEqual([]);
    expect(evalCondition({ ending: 'fog' }, { ending: 'fog' })).toBe(true);
    expect(evalCondition({ ending: 'fog' }, { ending: 'lamp' })).toBe(false);
    expect(evalCondition({ ending: 'fog' }, { ending: null })).toBe(false);
  });
  it('mark_playtime_base：把目前的遊戲時間記成時間起點', () => {
    expect(checkEffect({ mark_playtime_base: true })).toEqual([]);
    expect(checkEffect({ mark_playtime_base: 1 })).not.toEqual([]);
    expect(applyEffect({ mark_playtime_base: true }, { playtime_s: 4321, playtime_base: 0 }).playtime_base).toBe(4321);
  });
});

describe('continueTarget：章節結束後的「繼續」', () => {
  it('有結局的章節也能繼續（下一章已開放）；依條件分流（alt）', () => {
    const d = data();
    expect(continueTarget('finale', st({ ending: 'lamp' }), d)).toEqual({ map: 'office2', spawn: 'default', dialogue: 'dlg_open', next: 'next1' });
    expect(continueTarget('finale', st({ ending: 'fog', flags: { route_b: true } }), d)).toEqual({ map: 'dorm', spawn: 'default', dialogue: 'dlg_dorm', next: 'next1' });
  });
  it('下一章沒開放（manifest.chapters 沒有）→ null（結局畫面只有存檔、回標題）', () => {
    const d = data();
    d.manifest.chapters = ['finale'];
    expect(continueTarget('finale', st({ ending: 'lamp' }), d)).toBeNull();
  });
  it('沒有 continue → null', () => {
    expect(continueTarget('next1', st(), data())).toBeNull();
  });
});

describe('讀檔修復用同一套分流', () => {
  it('夢境中卻沒有醒來位置：改成這一章的起點，依旗標選 alt', () => {
    const d = data();
    const r = sanitizeLoadedState(st({ chapter: 'next1', chapter_done: ['finale'], location: { map: 'tower', x: 1, y: 0, dir: 'down' }, dream_return: null, flags: { route_b: true } }), d);
    expect(r.ok).toBe(true);
    expect(r.state.dream_return).toMatchObject({ map: 'dorm' });
    const r2 = sanitizeLoadedState(st({ chapter: 'next1', chapter_done: ['finale'], location: { map: 'tower', x: 1, y: 0, dir: 'down' }, dream_return: null }), d);
    expect(r2.state.dream_return).toMatchObject({ map: 'office2' });
  });
});

describe('clearRecord：通關回報的遊戲時間扣掉時間起點', () => {
  it('play_seconds＝playtime_s − playtime_base（不小於 0）', () => {
    expect(clearRecord('next1', st({ playtime_s: 9000, playtime_base: 7000, collapse: 5 }), null)).toEqual({ chapter: 'next1', ending: null, play_seconds: 2000, collapse: 5 });
    expect(clearRecord('next1', st({ playtime_s: 10, playtime_base: 0 }), 'lamp').play_seconds).toBe(10);
    expect(clearRecord('next1', st({ playtime_s: 5, playtime_base: 9 }), null).play_seconds).toBe(0);
  });
});

describe('newGameAt：從其他起點建立新遊戲', () => {
  it('依 alt_starts 的 state 建立：譜系（含 learned）、結局、旗標、道具、子彈、隊伍、已完成章節、晉升紀錄', () => {
    const d = data();
    const s = newGameAt('part2', { name: '艾琳', data: d });
    expect(s).toMatchObject({
      player: { name: '艾琳' }, chapter: 'next1', chapter_done: ['finale'], ending: 'lamp',
      lineage: { id: 'lin_a', rank: 7, learned: [{ id: 'lin_a', from: 9, to: 7 }] },
      flags: { trusted: true }, items: { item_x: 1 }, ammo: 6, collapse: 0, playtime_s: 0, playtime_base: 0,
      location: { map: 'office2', x: 1, y: 0, dir: 'down' },
      party: [{ id: 'hero', hp: null, sp: null }, { id: 'ally_a', hp: null, sp: null }],
      promotions: [{ lineage: 'lin_a', rank: 8, forced: false, chapter: 'c4' }],
    });
    expect(sanitizeLoadedState(s, d).ok).toBe(true);
  });
  it('找不到起點 → 丟錯', () => {
    expect(() => newGameAt('nope', { name: 'A', data: data() })).toThrow(/起點/);
  });
});

describe('第二輪審查修正', () => {
  it('夢境醒來的退路（chapterStartPlace）也依 state 選 alt', async () => {
    const { chapterStartPlace } = await import('../../web/src/core/dream.js');
    const d = data();
    expect(chapterStartPlace('next1', d, st({ flags: { route_b: true } }))).toMatchObject({ map: 'dorm' });
    expect(chapterStartPlace('next1', d, st())).toMatchObject({ map: 'office2' });
  });
  it('newGameAt：崩解、共鳴預設 0；起點可以設定', () => {
    const d = data();
    expect(newGameAt('part2', { name: 'A', data: d })).toMatchObject({ collapse: 0, resonance: {} });
    d.manifest.alt_starts[0].state.collapse = 30;
    d.manifest.alt_starts[0].state.resonance = { clue_found: 2 };
    expect(newGameAt('part2', { name: 'A', data: d })).toMatchObject({ collapse: 30, resonance: { clue_found: 2 } });
  });
});

describe('起點可以預設隊友階位（allies）', () => {
  it('newGameAt 帶入 state.allies', () => {
    const d = data();
    d.characters[1].lineage = { id: 'lin_a', rank: 8 };
    d.manifest.alt_starts[0].state.allies = { ally_a: { rank: 7 } };
    expect(newGameAt('part2', { name: 'A', data: d }).allies).toEqual({ ally_a: { rank: 7 } });
  });
});
