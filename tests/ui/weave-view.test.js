// 交織在畫面上：選單的晉升進度列出交織選項、交織失敗有專屬文字、HUD 的共鳴數字用只算目前譜系的合計。
import { describe, it, expect } from 'vitest';
import { promotionProgress, promoteFailedDialogue } from '../../web/src/ui/m5-view.js';
import { resonanceHud } from '../../web/src/ui/hud.js';

const POTION = (item) => ({ materials: [{ item, count: 1 }], resonance: 4, forced_collapse: 30 });
const data = {
  items: [{ id: 'item_feather', name: '羽' }, { id: 'item_ash', name: '灰' }],
  lineages: [
    { id: 'lin_a', source: 'src_x', weave_at: [6], resonance_events: ['event_a1'], ranks: [
      { rank: 9, name: '甲九' }, { rank: 8, name: '甲八' }, { rank: 7, name: '甲七' }, { rank: 6, name: '甲六', potion: POTION('item_ash') },
    ] },
    { id: 'lin_b', source: 'src_x', ranks: [{ rank: 9, name: '乙九' }, { rank: 8, name: '乙八' }, { rank: 7, name: '乙七' }, { rank: 6, name: '乙六', potion: POTION('item_feather') }] },
  ],
};
const state = (over = {}) => ({ items: { item_feather: 1 }, resonance: { event_a1: 2, event_b1: 9 }, lineage: { id: 'lin_a', rank: 7, learned: [{ id: 'lin_a', from: 9, to: 7 }] }, ...over });

describe('選單的晉升進度：交織選項', () => {
  it('列出可以交織的譜系與材料狀態；共鳴只算目前譜系的事件', () => {
    const p = promotionProgress(state(), data);
    expect(p.weaves).toEqual([{ lineage: 'lin_b', rank: 6, name: '乙六', canPromote: true }]);
    expect(p.lines.join('\n')).toContain('也可以交織');
    expect(p.lines.join('\n')).toContain('乙六（階 6）　材料已備齊');
    expect(p.resonance.have).toBe(2);
  });
  it('目前譜系沒有下一階、只能交織時也列出', () => {
    const d = { ...data, lineages: data.lineages.map((l) => (l.id === 'lin_a' ? { ...l, ranks: l.ranks.filter((r) => r.rank !== 6) } : l)) };
    const p = promotionProgress(state(), d);
    expect(p.next).toBeNull();
    expect(p.lines.join('\n')).toContain('乙六（階 6）');
  });
});

describe('交織失敗的文字', () => {
  it('promote_failed：weave 有專屬的說明（不是「譜系不同」）', () => {
    const dlg = promoteFailedDialogue({ type: 'promote_failed', promote_failed: 'weave', lineage: 'lin_b', rank: 6, missing: [] }, data);
    const text = JSON.stringify(dlg);
    expect(text).toContain('現在還不能改走這條譜系');
    expect(text).not.toContain('譜系不同');
  });
});

describe('HUD 的共鳴數字', () => {
  it('傳入已算好的合計（只算目前譜系的事件）', () => {
    expect(resonanceHud(2, 4).text).toBe('共鳴 2/4');
    expect(resonanceHud({ a: 1, b: 2 }).text).toBe('共鳴 3'); // 舊寫法：物件就全部加總
  });
});
