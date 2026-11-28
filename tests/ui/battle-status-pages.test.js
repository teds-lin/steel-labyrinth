// 戰鬥隊伍列的狀態太多時分頁輪播（web/src/battle-view.js 的 statusPages）：不再把第三個以後的狀態截成「…」。
import { describe, it, expect } from 'vitest';
import { statusPages, STATUS_MORE } from '../../web/src/battle-view.js';

// 用字數模擬寬度：每個字 13px，上限 88px（約 6 個字）
const fits = (t) => [...t].length * 13 <= 88;

describe('隊伍列狀態分頁', () => {
  it('沒有狀態 → 一頁空字串', () => {
    expect(statusPages([], fits)).toEqual(['']);
  });
  it('放得下 → 一頁，不加「›」', () => {
    expect(statusPages(['混亂2'], fits)).toEqual(['混亂2']);
  });
  it('放不下 → 分成多頁，每頁結尾「›」，每一頁都放得下，所有狀態都看得到', () => {
    const parts = ['混亂2', '攻擊↑', '防禦↓', '閃避↑'];
    const pages = statusPages(parts, fits);
    expect(pages.length).toBeGreaterThan(1);
    for (const p of pages) {
      expect(p.endsWith(STATUS_MORE)).toBe(true);
      expect(fits(p)).toBe(true);
    }
    const shown = pages.map((p) => p.slice(0, -STATUS_MORE.length)).join(' ').split(' ');
    expect(shown).toEqual(parts);
  });
  it('只有一個狀態、而且放不下 → 一頁，不加「›」（沒有下一頁）', () => {
    expect(statusPages(['很長很長的狀態名稱'], fits)).toEqual(['很長很長的狀態名稱']);
  });
  it('單一狀態就放不下時也自成一頁（畫面再用「…」截）', () => {
    expect(statusPages(['很長很長的狀態名稱', '混亂'], fits)).toEqual([`很長很長的狀態名稱${STATUS_MORE}`, `混亂${STATUS_MORE}`]);
  });
});
