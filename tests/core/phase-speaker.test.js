// 戰鬥中播放的階段對話：條件裡的 in_party 只算還站著的隊員（倒下的人不成立）；戰後寫回的隊伍不受影響。全部用假 id。
import { describe, it, expect } from 'vitest';
import { standingParty } from '../../web/src/core/battle/units.js';
import { Sim } from '../lib/sim.js';

describe('standingParty', () => {
  const party = [{ id: 'hero' }, { id: 'ally_a' }, { id: 'ally_b' }];
  it('依 p${i} 過濾、保留順序', () => {
    expect(standingParty(party, new Set())).toEqual(party);
    expect(standingParty(party, new Set(['p1']))).toEqual([party[0], party[2]]);
    expect(standingParty(party, new Set(['p0', 'p2']))).toEqual([party[1]]);
    expect(standingParty(party, new Set(['p0', 'p1', 'p2']))).toEqual([]);
  });
  it('集合裡有敵人的 uid 也不影響；不修改輸入', () => {
    const before = JSON.stringify(party);
    expect(standingParty(party, new Set(['e0', 'e1']))).toEqual(party);
    expect(JSON.stringify(party)).toBe(before);
  });
});

describe('模擬器：階段對話依 log 的順序判斷誰還站著', () => {
  const data = {
    story: [{ id: 'chap_x', dialogues: [
      { id: 'dlg_ph', start: 'p', nodes: [
        { id: 'p', branches: [{ if: { in_party: 'ally_a' }, next: 'a' }, { if: { in_party: 'ally_b' }, next: 'b' }], next: 'END' },
        { id: 'a', speaker: 'A', text: '提示 a', next: 'END' },
        { id: 'b', speaker: 'B', text: '提示 b', next: 'END' },
      ] },
    ] }],
  };
  const party = [{ id: 'hero', hp: 30, sp: 5 }, { id: 'ally_a', hp: 20, sp: 4 }, { id: 'ally_b', hp: 10, sp: 3 }];
  const state = { player: { name: '測試員' }, flags: {}, items: {}, party, pending: null };
  const after = [{ id: 'hero', hp: 12, sp: 1 }, { id: 'ally_a', hp: 1, sp: 0 }, { id: 'ally_b', hp: 9, sp: 3 }];
  const run = (log) => {
    const sim = new Sim(data, {
      state,
      battle: (encId, st) => ({ state: { ...st, party: after }, outcome: 'victory', next: null, log }),
    });
    sim.fight('enc_x');
    return sim;
  };
  const said = (sim) => sim.log.filter((l) => l.dialogue === 'dlg_ph').map((l) => l.speaker);
  it('[defeated p1, phase] → 改由站著的人講；記下站著的隊員', () => {
    const sim = run([{ type: 'defeated', uid: 'p1' }, { type: 'phase', uid: 'e0', index: 0, dialogue: 'dlg_ph' }]);
    expect(said(sim)).toEqual(['B']);
    expect(sim.phaseParties).toEqual([{ dialogue: 'dlg_ph', party: ['hero', 'ally_b'] }]);
  });
  it('[phase, defeated p1] → 原講者', () => {
    const sim = run([{ type: 'phase', uid: 'e0', index: 0, dialogue: 'dlg_ph' }, { type: 'defeated', uid: 'p1' }]);
    expect(said(sim)).toEqual(['A']);
    expect(sim.phaseParties).toEqual([{ dialogue: 'dlg_ph', party: ['hero', 'ally_a', 'ally_b'] }]);
  });
  it('兩人都倒下 → 沒有提示句；敵人倒下不影響', () => {
    const sim = run([{ type: 'defeated', uid: 'e0' }, { type: 'defeated', uid: 'p1' }, { type: 'defeated', uid: 'p2' }, { type: 'phase', uid: 'e1', index: 0, dialogue: 'dlg_ph' }]);
    expect(said(sim)).toEqual([]);
  });
  it('戰後的隊伍換了順序或換了人：講者照戰前的隊伍判定（戰鬥單位 p0、p1… 照戰前的隊伍編號）', () => {
    const log = [{ type: 'defeated', uid: 'p1' }, { type: 'phase', uid: 'e0', index: 0, dialogue: 'dlg_ph' }];
    for (const changed of [
      [{ id: 'hero', hp: 12, sp: 1 }, { id: 'ally_b', hp: 9, sp: 3 }, { id: 'ally_a', hp: 1, sp: 0 }], // 調換順序
      [{ id: 'hero', hp: 12, sp: 1 }, { id: 'ally_b', hp: 9, sp: 3 }, { id: 'ally_c', hp: 5, sp: 2 }], // 換掉一位
    ]) {
      const sim = new Sim(data, { state, battle: (encId, st) => ({ state: { ...st, party: changed }, outcome: 'victory', next: null, log }) });
      sim.fight('enc_x');
      expect(said(sim), changed.map((m) => m.id).join()).toEqual(['B']);
      expect(sim.phaseParties).toEqual([{ dialogue: 'dlg_ph', party: ['hero', 'ally_b'] }]);
      expect(sim.state.party).toBe(changed);
    }
  });
  it('戰後的隊伍等於解析器回傳的隊伍（成員、順序、生命、靈力）', () => {
    const sim = run([{ type: 'defeated', uid: 'p1' }, { type: 'phase', uid: 'e0', index: 0, dialogue: 'dlg_ph' }]);
    expect(sim.state.party).toBe(after);
    expect(sim.state.party).toEqual([{ id: 'hero', hp: 12, sp: 1 }, { id: 'ally_a', hp: 1, sp: 0 }, { id: 'ally_b', hp: 9, sp: 3 }]);
  });
});
