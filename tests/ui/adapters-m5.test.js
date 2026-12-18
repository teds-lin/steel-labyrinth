// adapters.js M5：調查／殘響鍵自動選可用的免費探索標籤（借聲、換影），並回報用了哪個標籤（畫面演出用）。
import { describe, it, expect } from 'vitest';
import { loadDir, M5_FIXTURE_DIR } from './load-fixture.js';
import { investigateFacing, echoFacing } from '../../web/src/adapters.js';
import { NOTHING_HERE_MESSAGE } from '../../web/src/core/interact.js';

const data = loadDir(M5_FIXTURE_DIR);
const room = data.maps.find((m) => m.id === 'fx_room');
const at = (x, y, dir, o = {}) => ({
  schema_version: 4, player: { name: '艾琳' }, lineage: { id: 'trace', rank: 9 }, location: { map: 'fx_room', x, y, dir },
  flags: {}, items: {}, echo: { charges: 0 }, collapse: 0, resonance: {}, chapter: 'fx_ch4', chapter_done: [], playtime_s: 0,
  party: [{ id: 'hero', hp: null, sp: null }], ammo: 0, pending: null, dream_return: null, promotions: [], ending: null, ...o,
});
// 借聲門在 (7,1)：從 (7,2) 面向上；換影門在 (8,4)：從 (7,4) 面向右
const voiceDoor = (o) => at(7, 2, 'up', o);
const shadowDoor = (o) => at(7, 4, 'right', o);

describe('調查：解鎖時回報用了哪個探索標籤', () => {
  it('階 8 有 voice → 調查借聲門以 voice 解開，unlock.tag＝voice', () => {
    const r = investigateFacing(room, voiceDoor({ lineage: { id: 'trace', rank: 8 } }), data);
    expect(r.state.flags.fx5_voice_open).toBe(true);
    expect(r.dialogues).toEqual(['dlg_fx5_voice_open']);
    expect(r.unlock).toEqual({ tag: 'voice' });
  });
  it('階 9 沒有 voice → 鎖著，unlock 為 null', () => {
    const r = investigateFacing(room, voiceDoor(), data);
    expect(r.state.flags.fx5_voice_open).toBeUndefined();
    expect(r.dialogues).toEqual(['dlg_fx5_voice_locked']);
    expect(r.unlock).toBeNull();
  });
  it('用道具解開時 unlock 為 null（不是標籤）', () => {
    const r = investigateFacing(room, voiceDoor({ items: { old_key: 1 } }), data);
    expect(r.lookFirst).toBe(false); // 這道門沒有 look
    const seen = { ...room, objects: room.objects.map((o) => (o.x === 7 && o.y === 1 ? { ...o, look: 'dlg_any' } : o)) };
    const first = investigateFacing(seen, voiceDoor({ items: { old_key: 1 } }), data);
    expect([first.lookFirst, first.dialogues[0]]).toEqual([true, 'dlg_any']); // 這一次才解開：先在還沒開的狀態播 look
    expect(investigateFacing(seen, first.state, data).lookFirst).toBe(false); // 早就開著
    expect(r.state.flags.fx5_voice_open).toBe(true);
    expect(r.unlock).toBeNull();
  });
});

describe('調查：用調查鍵自己的標籤解鎖（回溯照舊播演出，其他譜系不播）', () => {
  // 沒有 look、也沒有給 on_tag 的鎖：解開之後沒有任何對話，提示只看「有沒有用標籤解開」
  const lockOf = (lock = {}) => ({ id: 'obj_gate', x: 3, y: 2, solid: true, lock: { flag: 'gate_open', solvable_by: ['trace', 'gaze', 'push'], fallback: 'item:old_key', locked: 'dlg_locked', ...lock } });
  const mapOf = (obj) => ({ ...room, objects: [obj] });
  const withLin = { ...data, lineages: [...data.lineages, { id: 'lin_x', source: 'mirror', ranks: [
    { rank: 9, name: '甲', field: ['gaze'], field_labels: { gaze: '凝視' } }, { rank: 8, name: '乙', field: ['push'], field_labels: { push: '推門' } },
  ] }] };
  const TRACE = { id: 'trace', rank: 9, learned: [{ id: 'trace', from: 9, to: 9 }] };
  const OTHER = { id: 'lin_x', rank: 9, learned: [{ id: 'lin_x', from: 9, to: 9 }] };
  const OTHER8 = { id: 'lin_x', rank: 8, learned: [{ id: 'lin_x', from: 9, to: 8 }] };
  const TO_TRACE = { id: 'trace', rank: 8, learned: [{ id: 'lin_x', from: 9, to: 9 }, { id: 'trace', from: 8, to: 8 }] };
  const press = (obj, lineage, o = {}) => investigateFacing(mapOf(obj), at(2, 2, 'right', { lineage, ...o }), withLin);

  it('沒學過讀痕者用自己的調查鍵標籤解開 → unlock 是 null（不跳「【標籤名】發動」），對話照播', () => {
    const r = press(lockOf({ on_tag: { gaze: 'dlg_gaze' } }), OTHER);
    expect(r.state.flags.gate_open).toBe(true);
    expect(r.dialogues).toEqual(['dlg_gaze']);
    expect(r.unlock).toBeNull();
    expect(r.message).toBeNull();
  });
  it('讀痕者（含交織後學過讀痕者）用 trace 解開 → 照舊 { tag: trace }', () => {
    for (const l of [TRACE, { id: 'trace', rank: 9 }, TO_TRACE]) {
      const r = press(lockOf({ solvable_by: ['trace'], on_tag: { trace: 'dlg_trace' } }), l);
      expect(r.state.flags.gate_open, JSON.stringify(l)).toBe(true);
      expect(r.unlock).toEqual({ tag: 'trace' });
    }
  });
  it('學過讀痕者以後，原本譜系的入門標籤不是調查鍵 → 照舊回傳', () => {
    expect(press(lockOf({ solvable_by: ['gaze'] }), TO_TRACE).unlock).toEqual({ tag: 'gaze' });
  });
  it('沒學過讀痕者用調查鍵以外的標籤解開 → 照舊回傳', () => {
    expect(press(lockOf({ solvable_by: ['push'] }), OTHER8).unlock).toEqual({ tag: 'push' });
  });
  it('剛用標籤解開、沒有任何對話：不可以說「這裡沒什麼特別的」（unlock 濾成 null 也一樣）', () => {
    for (const l of [TRACE, OTHER]) {
      const r = press(lockOf(), l);
      expect(r.state.flags.gate_open, l.id).toBe(true);
      expect(r.dialogues).toEqual([]);
      expect(r.message, l.id).not.toBe(NOTHING_HERE_MESSAGE);
      expect(r.message, l.id).toBeNull();
    }
  });
  it('沒有 look、早就開著的鎖再調查 → 讀痕者與其他譜系都照舊「這裡沒什麼特別的」', () => {
    for (const l of [TRACE, OTHER, TO_TRACE]) {
      const r = press(lockOf(), l, { flags: { gate_open: true } });
      expect(r.dialogues).toEqual([]);
      expect(r.unlock).toBeNull();
      expect(r.message, l.id).toBe(NOTHING_HERE_MESSAGE);
    }
  });
});

describe('殘響鍵（解鎖鍵）：鎖不吃 trace 時，自動改用可用的免費標籤', () => {
  it('階 7 對換影門按殘響 → 以 shadow 解開（不扣殘響、不加崩解）', () => {
    const s = shadowDoor({ lineage: { id: 'trace', rank: 7 } });
    const r = echoFacing(room, s, data);
    expect(r.state.flags.fx5_shadow_open).toBe(true);
    expect(r.dialogues).toEqual(['dlg_fx5_shadow_open']);
    expect(r.unlock).toEqual({ tag: 'shadow' });
    expect(r.state.collapse).toBe(0);
  });
  it('沒有能用的標籤 → 照舊（沒有殘留痕跡）', () => {
    const r = echoFacing(room, shadowDoor({ lineage: { id: 'trace', rank: 8 } }), data);
    expect(r.state.flags.fx5_shadow_open).toBeUndefined();
    expect(r.message).toBe('沒有殘留痕跡');
    expect(r.unlock ?? null).toBeNull();
  });
  it('有鑰匙也不會用殘響鍵開（殘響鍵只用標籤）', () => {
    const r = echoFacing(room, shadowDoor({ items: { old_key: 1 } }), data);
    expect(r.state.flags.fx5_shadow_open).toBeUndefined();
  });
});

describe('對空地調查：給一句提示，不是毫無反應', () => {
  const s = at(2, 2, 'right');
  const empty = { ...room, objects: [] };
  it('面前沒有物件 → 「這裡沒什麼特別的」，不改 state', () => {
    const r = investigateFacing(empty, s, data);
    expect(r.message).toBe(NOTHING_HERE_MESSAGE);
    expect(r.dialogues).toEqual([]);
    expect(r.state).toBe(s);
  });
  it('面前的物件沒有任何可看的內容 → 同樣的提示', () => {
    const bare = { ...room, objects: [{ id: 'obj_bare', x: 3, y: 2, sprite: 'crate' }] };
    expect(investigateFacing(bare, s, data).message).toBe(NOTHING_HERE_MESSAGE);
  });
  it('面前是出口（門口、樓梯）→ 不給提示（走過去就會換地圖）', () => {
    const withExit = { ...empty, exits: [{ x: 3, y: 2, to: 'fx_room', spawn: 'start' }] };
    expect(investigateFacing(withExit, s, data).message).toBeNull();
  });
  it('有對話的物件不給提示', () => {
    const r = investigateFacing(room, voiceDoor({ lineage: { id: 'trace', rank: 8 } }), data);
    expect(r.message).toBeNull();
  });
});
