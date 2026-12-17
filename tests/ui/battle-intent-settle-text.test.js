// 戰鬥畫面文字：敵人改變下一步、睡著看不出下一步、狀態沒有效果（回合上限 0）、一次全部結算延遲傷害。全部用假台詞與假 id。
import { describe, it, expect } from 'vitest';
import { describe as describeEv } from '../../web/src/battle-view.js';

const labels = { p0: '甲', e0: '乙' };
const data = { skills: [{ id: 'jab_x', name: '戳', target: 'enemy' }, { id: 'wide_x', name: '掃', target: 'enemy_all' }], items: [], enemies: [] };

describe('intent_changed：揭露過才顯示', () => {
  it('揭露時「X改變了下一步：…」（沿用意圖的寫法）', () => {
    const ev = { type: 'intent_changed', uid: 'e0', skill: 'jab_x', skill_name: '戳', intent_target: 'p0', intent_target_name: '甲', revealed: true };
    expect(describeEv(ev, labels, data)).toBe('乙改變了下一步：戳 → 甲');
    expect(describeEv({ ...ev, skill: 'wide_x', skill_name: '掃', intent_target: null, intent_target_name: null }, labels, data)).toBe('乙改變了下一步：掃 → 全體');
  });
  it('沒揭露時沒有文字', () => {
    expect(describeEv({ type: 'intent_changed', uid: 'e0', skill: 'jab_x', skill_name: '戳', intent_target: 'p0', intent_target_name: '甲', revealed: false }, labels, data)).toBe(null);
  });
});

describe('intent_revealed：下一步被睡眠取消、還沒醒時', () => {
  it('sleeping: true →「X睡著了，看不出下一步」', () => {
    const ev = { type: 'intent_revealed', source: 'p0', target: 'e0', target_name: '乙', sleeping: true, skill: null, skill_name: null, intent_target: null, intent_target_name: null };
    expect(describeEv(ev, labels, data)).toBe('乙睡著了，看不出下一步');
  });
  it('對照：一般的看穿照舊', () => {
    const ev = { type: 'intent_revealed', source: 'p0', target: 'e0', target_name: '乙', skill: 'jab_x', skill_name: '戳', intent_target: 'p0', intent_target_name: '甲' };
    expect(describeEv(ev, labels, data)).toBe('看穿了乙的下一步：戳 → 甲');
  });
});

describe('status_immune、delayed_none、delayed_settled', () => {
  it('對X沒有效果（和 status_no_effect 同一句）', () => {
    expect(describeEv({ type: 'status_immune', source: 'p0', target: 'e0', status: 'sleep' }, labels, data)).toBe('對乙沒有效果');
    expect(describeEv({ type: 'status_immune', source: 'p0', target: 'e0', status: 'sleep' }, labels, data))
      .toBe(describeEv({ type: 'status_no_effect', source: 'p0', target: 'e0', status: 'nightmare' }, labels, data));
  });
  it('沒有待結算、全部結算', () => {
    expect(describeEv({ type: 'delayed_none', source: 'p0', target: 'e0' }, labels, data)).toBe('乙身上沒有待結算');
    expect(describeEv({ type: 'delayed_settled', uid: 'e0', source: 'p0', amount: 12, hp: 3 }, labels, data)).toBe('乙的待結算全部結算，受到 12 點傷害');
  });
});
