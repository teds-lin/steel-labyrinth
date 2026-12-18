// 觸控面板第二顆能力鍵（調查鍵）的名稱：還沒有譜系時是暫時的「殘響」；喝下靈劑後是譜系能力（view.tag 的顯示名稱，資料提供），
// 與 HUD 的「回溯 ∞」一致（玩家回饋：按鈕寫殘響、實際是回溯）。學過讀痕者時 tag 是 trace（回溯）；沒學過的依目前譜系換名。
import { describe, it, expect } from 'vitest';
import { abilityButtonLabel, echoHud } from '../../web/src/ui/hud.js';

const data = { lineages: [
  { id: 'trace', ranks: [{ rank: 9, field_labels: { trace: '回溯' } }, { rank: 8, field_labels: { voice: '借聲' } }] },
  { id: 'dream', ranks: [{ rank: 9, field_labels: { dreamwalk: '探夢' } }] },
] };

describe('abilityButtonLabel', () => {
  it('還沒有譜系（只有暫時的殘響）時顯示「殘響」', () => {
    expect(abilityButtonLabel({ free: false, charges: 3 }, data)).toBe('殘響');
    expect(abilityButtonLabel({ free: false, charges: 0 }, data)).toBe('殘響');
  });
  it('譜系提供 trace（免費）時顯示資料裡的名稱「回溯」', () => {
    expect(abilityButtonLabel({ free: true, charges: 0 }, data)).toBe('回溯');
  });
  it('資料沒有提供名稱時退回「回溯」', () => {
    expect(abilityButtonLabel({ free: true }, { lineages: [] })).toBe('回溯');
  });
  it('沒有資訊時當作殘響', () => {
    expect(abilityButtonLabel(undefined, data)).toBe('殘響');
  });
});

describe('調查鍵依譜系換名（view.tag）', () => {
  it('tag 是 trace 或沒有 tag：「回溯」（讀痕者存檔照舊）', () => {
    expect(abilityButtonLabel({ free: true, charges: 0, usable: true, tag: 'trace' }, data)).toBe('回溯');
    expect(abilityButtonLabel({ free: true, tag: 'trace' }, { lineages: [] })).toBe('回溯');
  });
  it('其他譜系：用 field_labels 的名稱，沒有就顯示標籤 id', () => {
    expect(abilityButtonLabel({ free: true, tag: 'dreamwalk' }, data)).toBe('探夢');
    expect(abilityButtonLabel({ free: true, tag: 'repair' }, data)).toBe('repair');
  });
  it('不是免費（暫時的殘響）時一律「殘響」', () => {
    expect(abilityButtonLabel({ free: false, charges: 2, tag: 'trace' }, data)).toBe('殘響');
  });
  it('給了 state 時照主角實際學過的區間取名稱（同一個標籤在兩條譜系名稱不同；同一條譜系取已到達的最高階）', () => {
    const two = { lineages: [
      { id: 'a', ranks: [{ rank: 9, field: ['gate'], field_labels: { gate: '甲門' } }] },
      { id: 'b', ranks: [{ rank: 9, field: ['gate'], field_labels: { gate: '乙門' } }, { rank: 8, field: ['gate'], field_labels: { gate: '乙大門' } }] },
    ] };
    expect(abilityButtonLabel({ free: true, tag: 'gate' }, two, { lineage: { id: 'b', rank: 9 } })).toBe('乙門');
    expect(abilityButtonLabel({ free: true, tag: 'gate' }, two, { lineage: { id: 'b', rank: 8 } })).toBe('乙大門');
    expect(abilityButtonLabel({ free: true, tag: 'gate' }, two, { lineage: { id: 'a', rank: 9 } })).toBe('甲門');
    expect(abilityButtonLabel({ free: true, tag: 'gate' }, two)).toBe('甲門');
    expect(abilityButtonLabel({ free: true, tag: 'trace' }, data, { lineage: { id: 'trace', rank: 9 } })).toBe('回溯');
  });
  it('HUD：免費時寫「<名稱> ∞」；沒給名稱時照舊「回溯 ∞」', () => {
    expect(echoHud({ free: true, charges: 0 }).text).toBe('回溯 ∞');
    expect(echoHud({ free: true, charges: 0, label: '回溯' }).text).toBe('回溯 ∞');
    expect(echoHud({ free: true, charges: 0, label: '探夢' })).toEqual({ text: '探夢 ∞', filled: 0, free: true });
    expect(echoHud({ free: false, charges: 1, max: 3, label: '探夢' }).text).toBe('殘響 ●○○');
  });
});
