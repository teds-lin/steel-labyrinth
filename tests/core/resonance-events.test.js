// 共鳴只算目前譜系的 resonance_events：第一部劇情裡給的每個共鳴事件都屬於某條譜系的清單；
// 不在讀痕者清單裡的事件讀痕者拿不到，所以第一部讀痕者的晉升門檻結果不變。（事件名稱是否正確由 validate 檢查。）
import { describe, it, expect } from 'vitest';
import { loadDir, WEB_DATA_DIR } from '../ui/load-fixture.js';

const data = loadDir(WEB_DATA_DIR);

function* resonanceEvents(node) {
  if (Array.isArray(node)) { for (const x of node) yield* resonanceEvents(x); return; }
  if (node === null || typeof node !== 'object') return;
  if (typeof node.resonance === 'string') yield node.resonance;
  for (const v of Object.values(node)) yield* resonanceEvents(v);
}

describe('第一部的共鳴事件都屬於某條譜系', () => {
  const trace = data.lineages.find((l) => l.id === 'trace');
  it('讀痕者有 resonance_events', () => {
    expect(trace.resonance_events).toEqual(['clue_found', 'deduction_correct', 'lie_exposed']);
  });
  it('第一部的劇情（序章～終章）裡的每個 resonance 效果都在清單裡', () => {
    const PART1 = ['prologue', 'chapter1', 'chapter2', 'chapter3', 'chapter4', 'chapter5', 'chapter6', 'chapter7', 'finale'];
    const used = new Set(resonanceEvents(data.story.filter((s) => PART1.includes(s.id))));
    expect(used.size).toBeGreaterThan(0);
    const all = new Set(data.lineages.flatMap((l) => l.resonance_events ?? []));
    for (const ev of used) expect(all.has(ev), ev).toBe(true);
    // 讀痕者自己的事件第一部都還在用
    for (const ev of trace.resonance_events) expect(used.has(ev), ev).toBe(true);
  });
});
